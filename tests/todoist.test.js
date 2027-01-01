const test = require('node:test');
const assert = require('node:assert/strict');
const handler = require('../api/todoist.js');

const code = 'a-test-access-code-of-24-characters';
const token = 'example-test-token';
const project = 'example-project';
function setup(mock, options={}) {
  process.env.GAIN_ACCESS_CODE = code;
  process.env.TODOIST_TOKEN = options.token ?? token;
  process.env.TODOIST_PROJECT_ID = project;
  const calls = [];
  global.fetch = async (url, opts) => {
    const call = {url: new URL(url), method: opts.method || 'GET', headers: opts.headers, body: opts.body ? JSON.parse(opts.body) : undefined};
    calls.push(call);
    return mock(call, calls.length);
  };
  return calls;
}
const response = (data, status=200) => new Response(JSON.stringify(data), {status, headers:{'content-type':'application/json'}});
async function invoke(body, {authorization='Bearer '+code, method='POST'}={}) {
  const res = {statusCode:200, setHeader(){}, status(n){this.statusCode=n;return this;}, json(data){this.data=data;return this;}};
  await handler({method,headers:{authorization},body},res);
  return {status:res.statusCode,data:res.data};
}
const projectResult = () => response({id:project,name:'Test shopping'});
const list = (items=[], next_cursor=null) => response({results:items.map(content=>({content})),next_cursor});

test('authorized diagnostic is read-only and accepts copied Bearer prefix', async () => {
  const calls=setup(c=>c.url.pathname.includes('/projects/')?projectResult():list(),{token:'  Bearer '+token+'  '});
  const result=await invoke({action:'test'});
  assert.equal(result.status,200);
  assert.deepEqual(result.data,{connected:true,project:'Test shopping'});
  assert.equal(calls.length,2);
  assert.ok(calls.every(c=>c.method==='GET' && c.headers.Authorization==='Bearer '+token));
});
test('sync reads all task pages, avoids quantities/duplicate variants, adds only missing', async () => {
  const calls=setup(c=>{
    if(c.url.pathname.includes('/projects/')) return projectResult();
    if(c.method==='POST') return response({id:'new'});
    return c.url.searchParams.get('cursor') ? list(['500 g Reis']) : list(['Nudeln – 500 g','Bananen – 2 Stück'],'next-page');
  });
  const result=await invoke({items:['150 g Nudeln','150 g Reis','1 Banane','250 g Pesto','500 g Pesto','2 Zwiebeln']});
  assert.equal(result.status,200);
  assert.deepEqual(result.data,{added:2,skipped:4});
  assert.deepEqual(calls.filter(c=>c.method==='POST').map(c=>c.body),[{content:'250 g Pesto',project_id:project},{content:'2 Zwiebeln',project_id:project}]);
  assert.equal(calls[2].url.searchParams.get('project_id'),project);
  assert.equal(calls[2].url.searchParams.get('limit'),'100');
});
test('wrong access code never calls Todoist', async () => {
  const calls=setup(()=>{throw Error('must not fetch')});
  assert.equal((await invoke({items:['Milk']},{authorization:'Bearer wrong'})).status,401);
  assert.equal(calls.length,0);
});
test('invalid input never calls Todoist', async () => {
  const calls=setup(()=>{throw Error('must not fetch')});
  assert.equal((await invoke({items:[1]})).status,400);
  assert.equal((await invoke({items:['Milk']},{method:'GET'})).status,405);
  assert.equal(calls.length,0);
});
test('invalid token format never calls Todoist', async () => {
  const calls=setup(()=>{throw Error('must not fetch')},{token:'invalid token'});
  assert.equal((await invoke({items:['Milk']})).status,503);
  assert.equal(calls.length,0);
});
test('Todoist 401 is specific and no token or upstream body is exposed', async () => {
  const calls=setup(()=>response({secret:token},401));
  const result=await invoke({items:['Milk']});
  assert.equal(result.status,502);
  assert.match(result.data.error,/HTTP 401/);
  assert.ok(!JSON.stringify(result).includes(token));
  assert.equal(calls.length,1);
});
test('wrong or inaccessible project is reported separately', async () => {
  setup(()=>response({message:'Not found'},404));
  const result=await invoke({action:'test'});
  assert.equal(result.status,502);
  assert.match(result.data.error,/Projekt-ID/);
});
test('partial write reports progress without pretending all tasks were created', async () => {
  let writes=0;
  setup(c=>c.url.pathname.includes('/projects/')?projectResult():c.method==='GET'?list():++writes===1?response({id:'new'}):response({},429));
  const result=await invoke({items:['Milk','Eggs','Bread']});
  assert.equal(result.status,502);
  assert.equal(result.data.added,1);
  assert.match(result.data.error,/zu viele Anfragen/);
});
