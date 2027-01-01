const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const script=fs.readFileSync(require('node:path').join(__dirname,'../index.html'),'utf8').match(/<script>([\s\S]*?)<\/script>/)[1];
function app(saved={meals:[],shop:[],weights:[{date:'2025-01-15',w:75.6}],goal:3000}){
  const elements={'#nav':{innerHTML:''},'#view':{innerHTML:''},'#custom-name':{value:''},'#custom-kcal':{value:'',focus(){}},'#custom-error':{textContent:''}};
  const localStorage={gain:JSON.stringify(saved)};
  const context=vm.createContext({document:{querySelector:s=>elements[s]??(elements[s]={innerHTML:'',textContent:''})},navigator:{},localStorage,console});
  vm.runInContext(script,context);
  return {run:source=>vm.runInContext(source,context),view:()=>elements['#view'].innerHTML,enter:(name,kcal)=>{elements['#custom-name'].value=name;elements['#custom-kcal'].value=kcal;vm.runInContext('addCustomMeal({preventDefault(){}})',context)},error:()=>elements['#custom-error'].textContent,saved:()=>JSON.parse(localStorage.gain)};
}
test('Today offers manual entry; name and calories are stored and included in the live total',()=>{
  const a=app();
  assert.match(a.view(),/\+ Eigene Mahlzeit/);
  a.run('toggleManualMeal()');
  assert.match(a.view(),/id="custom-name"/);
  assert.match(a.view(),/id="custom-kcal"/);
  a.enter('Pizza','650');
  assert.match(a.view(),/650 \/ 3000 kcal/);
  assert.match(a.view(),/Pizza<small>650 kcal/);
  assert.equal(a.saved().meals[0].name,'Pizza');
  assert.equal(a.saved().meals[0].kcal,650);
  assert.equal(a.saved().meals[0].type,'custom');
  assert.equal(a.saved().meals[0].date,a.run('day()'));
  assert.equal(a.saved().weights[0].w,75.6);
});
test('anonymous calories are accepted and mixed with existing recipe history',()=>{
  const a=app();
  a.run('add(0,1);toggleManualMeal()');
  a.enter('   ','450');
  assert.match(a.view(),/1453 \/ 3000 kcal/);
  assert.match(a.view(),/Eigene Mahlzeit<small>450 kcal/);
  const reopened=app(a.saved());
  assert.match(reopened.view(),/1453 \/ 3000 kcal/);
  assert.match(reopened.view(),/1.000-kcal-Shake/);
  assert.match(reopened.view(),/Eigene Mahlzeit/);
});
test('invalid calories do not add a meal',()=>{
  const a=app();
  a.run('toggleManualMeal()');
  for(const value of ['','0','-100','23.3','Infinity','100000','abcd'])a.enter('Test',value);
  assert.equal(a.saved().meals.length,0);
  assert.match(a.error(),/ganze Kalorienzahl/);
});
test('custom meal names are escaped and deleting recalculates the total',()=>{
  const a=app();
  a.run('toggleManualMeal()');
  a.enter('<img src=x onerror=alert(1)>','500');
  assert.match(a.view(),/&lt;img src=x onerror=alert\(1\)&gt;/);
  assert.doesNotMatch(a.view(),/<img src=x/);
  a.run('d.meals.splice(0,1);save();render()');
  assert.match(a.view(),/0 \/ 3000 kcal/);
  assert.equal(a.saved().meals.length,0);
});
test('custom meals appear in the existing history and do not touch the shopping list',()=>{
  const initial={meals:[],shop:[{n:'Brot',on:true}],weights:[],goal:2400};
  const a=app(initial);
  a.run('toggleManualMeal()');a.enter('Brotzeit','390');
  a.run("go('Verlauf')");
  assert.match(a.view(),/1 Mahlzeiten/);
  assert.deepEqual(a.saved().shop,initial.shop);
  assert.equal(a.saved().goal,2400);
});
