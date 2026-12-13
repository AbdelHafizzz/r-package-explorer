import {test} from "node:test";
import assert from "node:assert/strict";
import {selectorCandidates,splitMetadata,exactSpan} from "../src/graph-selectors.ts";
import {graphIdentity} from "../src/graph-storage.ts";
import {modelGraphCandidates} from "../src/graph-extraction.ts";

test("selectors preserve constraints and roles without converting runtime or organizations into people",()=>{
  const fields={package:"Alpha",version:"1.4-8",depends:"R (≥ 4.0), Beta (>= 1.0)",license:"MIT + file LICENSE",
    author:"Jane Doe [aut, cre], Example Foundation [aut], Alex Doe [ctb]",maintainer:"Jane Doe <Jane at Example.org>"};
  const content="😀 Alpha\n"+Object.values(fields).join("\n");
  const {graph,observations}=selectorCandidates(content,"https://cran.r-project.org/web/packages/Alpha/index.html",fields);
  assert.equal(graph.edges.filter(e=>e.type==="DEPENDS_ON").length,1);
  assert.equal(graph.edges.find(e=>e.type==="DEPENDS_ON").props.constraint_raw,">= 1.0");
  assert.equal(observations.runtime_constraint,"R (≥ 4.0)");
  assert.equal(graph.edges.filter(e=>e.type==="AUTHORED_BY").length,1);
  assert.equal(graph.edges.filter(e=>e.type==="MAINTAINED_BY").length,2);
  assert.ok(graph.nodes.some(n=>n.props.email==="Jane@example.org"));
  assert.ok(!graph.nodes.some(n=>n.name==="Example Foundation" || n.name==="Alex Doe"));
  assert.throws(()=>selectorCandidates(content,"https://r-pkg.org/pkg/Beta",fields));
  assert.deepEqual(splitMetadata("Jane [aut, cre], Beta (>= 1.0)"),["Jane [aut, cre]","Beta (>= 1.0)"]);
  assert.throws(()=>splitMetadata("Jane [aut, cre"));
});
test("identity keeps case-sensitive packages, full licenses and provisional people separate",()=>{
  const node={id:"n",type:"Person",name:"Dr. Jane Doe",props:{},...exactSpan("Jane","Jane")};
  const key=(n,p="Alpha",r="AUTHORED_BY")=>graphIdentity(n,p,r).key;
  assert.notEqual(key(node),key(node,"Beta"));
  assert.notEqual(key(node),key(node,"Alpha","MAINTAINED_BY"));
  assert.equal(key({...node,props:{email:"Jane@EXAMPLE.org"}}),key({...node,props:{email:"Jane@example.org"}},"Beta"));
  assert.notEqual(key({...node,props:{email:"Jane@example.org"}}),key({...node,name:"John Doe",props:{email:"Jane@example.org"}}));
  assert.notEqual(key({...node,type:"Package",props:{package_name:"Alpha"}}),key({...node,type:"Package",props:{package_name:"alpha"}}));
  assert.notEqual(key({...node,type:"License",props:{expression:"MIT"}}),key({...node,type:"License",props:{expression:"MIT + file LICENSE"}}));
  assert.equal(key({...node,type:"Topic",props:{label:"ABC"},quote:"approximate Bayesian computation (ABC)"}),"approximate bayesian computation");
  assert.equal(key({...node,type:"Topic",props:{label:"ABC"},quote:"ABC"}),"abc");
});
test("model extraction rejects invented spans, relations and selector rediscovery",()=>{
  const content="Alpha provides the afill function for filling arrays. Alpha supports accessibility.";
  const parse=facts=>modelGraphCandidates(JSON.stringify({facts}),content,"Alpha");
  assert.equal(parse([{type:"PROVIDES_FUNCTION",name:"afill",quote:"Alpha provides the afill function for filling arrays."}]).edges.length,1);
  for(const fact of [{type:"DEPENDS_ON",name:"Beta",quote:content},
    {type:"COVERS",name:"security",quote:content},
    {type:"COVERS",name:"accessibility",quote:"Alpha guarantees accessibility."},
    {type:"PROVIDES_FUNCTION",name:"accessibility",quote:"Alpha supports accessibility."}])assert.throws(()=>parse([fact]));
});
