const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const script=fs.readFileSync(require('node:path').join(__dirname,'../index.html'),'utf8').match(/<script>([\s\S]*?)<\/script>/)[1];
const initial={meals:[{i:0,p:1,date:'2025-01-15'},{i:9,p:1,date:'2025-01-15'},{i:15,p:1,date:'2025-01-15'}],shop:[],weights:[{date:'2025-01-15',w:75.6}],goal:2600};
function app() {
  const elements={'#nav':{innerHTML:''},'#view':{innerHTML:''}};
  const localStorage={gain:JSON.stringify(initial)};
  const context=vm.createContext({document:{querySelector:s=>elements[s]??(elements[s]={innerHTML:'',textContent:''})},navigator:{},localStorage,console});
  vm.runInContext(script,context);
  return {run:source=>vm.runInContext(source,context),view:()=>elements['#view'].innerHTML,localStorage};
}
const oldNames=['1.000-kcal-Shake','Pesto-Pasta','Cremige Gnocchi','Käse-Avocado-Quesadillas','Sahne-Pasta','Gebratener Reis mit Ei','Rührei mit Avocadobrot','Tortellini Tomate-Sahne','Halloumi-Wraps','Kokos-Kichererbsen-Curry','Grilled Cheese'];
const oldCalories=[1003,950,900,1000,1050,800,900,950,1050,950,850];
test('all eleven legacy dishes have detailed steps, protein and a smaller portion',()=>{
  const a=app();
  for(let i=0;i<11;i++){
    a.run("go('Rezepte');sel="+i+";render()");
    assert.equal(a.run("R["+i+"][1]"),oldNames[i]);
    assert.equal(a.run("R["+i+"][2]"),oldCalories[i]);
    assert.match(a.view(),/g Protein/);
    assert.match(a.view(),/Kleinere Portion/);
    assert.match(a.view(),/Beide/);
    assert.ok((a.view().match(/<li>/g)||[]).length>=3);
    assert.ok(a.run("GAIN_RECIPES["+i+"].vegetarian.length")>0);
    assert.ok(a.run("GAIN_RECIPES["+i+"].protein")>0);
  }
  assert.deepEqual(JSON.parse(a.localStorage.gain),initial);
});
test('smaller vegetarian serving and combined shopping for an existing recipe are accurate',()=>{
  const a=app();
  a.run("go('Rezepte');sel=1;recipeMode='vegetarian';render()");
  assert.match(a.view(),/100 g Nudeln/);
  assert.match(a.view(),/40 g Pesto/);
  assert.doesNotMatch(a.view(),/Gegessen – für mich eintragen/);
  a.run("recipeMode='both';render()");
  assert.match(a.view(),/250 g Nudeln/);
  assert.match(a.view(),/100 g Pesto/);
  assert.match(a.view(),/65 g Hartkäse/);
  assert.match(a.view(),/950 kcal/);
  a.run("shopAdd()");
  assert.deepEqual(JSON.parse(a.localStorage.gain).shop.map(x=>[x.key,x.qty]),[['nudeln',250],['pesto',100],['hartkäse',65]]);
});
test('microwave rice is explicitly identified as cooked',()=>{
  const a=app();
  for(const i of [5,9]){
    a.run("go('Rezepte');sel="+i+";render()");
    assert.match(a.view(),/Mikrowellenreis (ist bereits gegart|= gegartes Packungsgewicht)/);
  }
});
test('logging an existing recipe preserves history and its stable calorie mapping',()=>{
  const a=app();
  a.run("go('Rezepte');sel=10;recipeMode='both';add(sel,1)");
  const d=JSON.parse(a.localStorage.gain);
  assert.deepEqual(d.meals.slice(0,3),initial.meals);
  assert.equal(d.meals[3].i,10);
  assert.equal(d.meals[3].p,1);
  assert.equal(a.run("R[d.meals[3].i][2]"),850);
  assert.deepEqual(d.weights,initial.weights);
  assert.equal(d.goal,2600);
});

test('all recipes omit the repetitive footer while keeping relevant preparation notes',()=>{
  const a=app();
  for(let i=0;i<16;i++){
    a.run("go('Rezepte');sel="+i+";render()");
    assert.doesNotMatch(a.view(),/Reis und Nudeln trocken gewogen\.|Nährwerte sind Näherungswerte\./);
    assert.match(a.view(),/Zutaten zur Einkaufsliste/);
  }
});
