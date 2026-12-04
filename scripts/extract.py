"""Deterministic block extraction. Input: JSON with html and url. Output: JSON."""
import json
import re
import sys
from urllib.parse import urljoin, urlsplit
from lxml import html, etree

def text(element):
    return " ".join(" ".join(element.itertext()).split())

def extract(source, url):
    tree = html.document_fromstring(source or "<html/>")
    anchors = [(a.get("href"),text(a)) for a in tree.xpath('//a[@href]')]
    for node in tree.xpath('//script|//style|//nav|//footer|//aside|//noscript|//header|//*[@role="navigation" or @role="banner" or @aria-label="Advertisement"]|//*[contains(concat(" ",normalize-space(@class)," ")," ad ")]'):
        if node.getparent() is not None:
            node.drop_tree()
    title = next((text(n) for n in tree.xpath("//h1|//title") if text(n)), "")
    roots = tree.xpath("//main|//article") or tree.xpath("//body") or [tree]
    root = roots[0]
    blocks, fields, links = [], {}, []
    for node in root.iter():
        tag = node.tag
        if tag == 'table':
            rows = [[text(cell) for cell in row.xpath("./td|./th")] for row in node.xpath(".//tr")]
            if any(rows): blocks.append({"type":"table","rows":rows})
        elif tag == 'pre':
            value=node.text_content().strip()
            if value: blocks.append({"type":"pre","text":value})
        elif tag in ('ol','ul') and not node.xpath('ancestor::table|ancestor::ul|ancestor::ol'):
            items = [text(li) for li in node.xpath('./li') if text(li)]
            if items: blocks.append({"type":tag,"items":items})
        elif tag in ('p','h1','h2','h3','h4','h5','h6') and not node.xpath('ancestor::table|ancestor::li'):
            value=text(node)
            if value: blocks.append({"type":tag,"text":value})
    for node in tree.xpath('//*[@itemprop]'):
        if node.get('itemprop') in ('price','priceCurrency','sku','material','brand','color','size','availability'):
            fields[node.get('itemprop')] = node.get('content') or text(node)
    for node in tree.xpath("//p"):
        value=text(node)
        matched=re.fullmatch(r"(Fabric weight|Wholesale price|Material|SKU):\s*(.+)",value,re.I)
        if matched: fields[matched[1].lower()]=matched[2]
    for href, label in anchors:
        try: target=urljoin(url,href)
        except ValueError: continue
        if urlsplit(target).scheme in ('http','https'):
            links.append({"target":target,"text":label})
    if urlsplit(url).hostname == 'rdrr.io' and urlsplit(url).path == '/find/':
        # The site's JS uses data-page and pushes this URL when Next is clicked.
        from urllib.parse import parse_qsl, urlencode, urlunsplit
        next_button = tree.xpath('//*[contains(concat(" ",normalize-space(@class)," ")," ifind-next ") and not(contains(concat(" ",normalize-space(@class)," ")," disabled "))]')
        current = tree.xpath('//*[contains(concat(" ",normalize-space(@class)," ")," ifind-page-num ")]/@data-page')
        if next_button and current and current[0].isdigit():
            parts=urlsplit(url)
            query=dict(parse_qsl(parts.query,keep_blank_values=True))
            query['page']=str(int(current[0])+1)
            links.append({'target':urlunsplit((parts.scheme,parts.netloc,parts.path,urlencode(query),'')),'text':'Next page'})
    for selector,key in [("//*[contains(concat(' ',normalize-space(@class),' '),' price ')]","price"),("//*[contains(concat(' ',normalize-space(@class),' '),' sku ')]","sku")]:
        matches=tree.xpath(selector)
        if matches and key not in fields: fields[key]=text(matches[0])
    if urlsplit(url).hostname == 'r-pkg.org' and urlsplit(url).path.startswith('/pkg/'):
        fields['package']=urlsplit(url).path.rsplit('/',1)[-1]
        sidebar=tree.xpath('//*[contains(concat(" ",normalize-space(@class)," ")," package-sidebar ")]')
        if sidebar:
            for node in sidebar[0].xpath('.//p'):
                strong=node.xpath('./strong|./a/strong')
                if not strong: continue
                label=text(strong[0]).rstrip(':')
                value=text(node)
                if node.xpath('./a[contains(@href,"/commits")]/strong'): fields['version']=label
                elif value.endswith(' license'): fields['license']=label
                elif label.lower() in ('imports','depends','suggests','authors'):
                    fields[label.lower()]=value[len(text(strong[0])):].strip()
    if urlsplit(url).hostname in ('cran.r-project.org', 'rdrr.io', 'www.rdocumentation.org'):
        # Conventional selectors for the package metadata tables; retain the table blocks too.
        names = {'version', 'license', 'depends', 'imports', 'suggests', 'published', 'author', 'maintainer', 'needscompilation'}
        for row in tree.xpath('//table//tr'):
            cells = row.xpath('./td|./th')
            if len(cells) == 2:
                key = text(cells[0]).rstrip(':').lower()
                if key in names: fields[key] = text(cells[1])
        match = re.search(r'/web/packages/([^/]+)/index\.html$|/cran/([^/]+)/|/packages/([^/]+)/', urlsplit(url).path)
        if match: fields['package'] = next(v for v in match.groups() if v)
    if not title or not blocks: raise ValueError("Expected a title and at least one content block")
    return {"title":title,"blocks":blocks,"fields":fields,"links":links}

if __name__=='__main__':
    try:
        data=json.load(sys.stdin); print(json.dumps(extract(data["html"],data["url"])))
    except (ValueError,etree.ParserError) as e:
        print(str(e),file=sys.stderr);sys.exit(2)
