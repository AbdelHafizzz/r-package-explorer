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
    for selector,key in [("//*[contains(concat(' ',normalize-space(@class),' '),' price ')]","price"),("//*[contains(concat(' ',normalize-space(@class),' '),' sku ')]","sku")]:
        matches=tree.xpath(selector)
        if matches and key not in fields: fields[key]=text(matches[0])
    if not title or not blocks: raise ValueError("Expected a title and at least one content block")
    return {"title":title,"blocks":blocks,"fields":fields,"links":links}

if __name__=='__main__':
    try:
        data=json.load(sys.stdin); print(json.dumps(extract(data["html"],data["url"])))
    except (ValueError,etree.ParserError) as e:
        print(str(e),file=sys.stderr);sys.exit(2)
