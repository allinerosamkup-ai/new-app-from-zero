import assert from "node:assert/strict";import {specificFallback,isSpecificGuidance,buildStateReport} from "./guidance-specific";
const c={mood:8,energy:5,goal:"Manifestar a partir do meu estado",factors:["good_talk"],emotions:["Esperançosa"],history:[{mood:8,energy:5},{mood:6,energy:6}]};
const g=specificFallback(c);assert.match(g.diagnosis,/6,5\/10/);assert.match(g.diagnosis,/Boa conversa/);assert.match(g.freshAction.title,/Manifestar/);assert.equal(isSpecificGuidance(g,c),true);
assert.equal(isSpecificGuidance({headline:"Seu estado pede um passo gentil",diagnosis:"Aproveite",freshAction:{title:"Pausa ativa",why:"x"}},c),false);
console.log("guidance-specific ok");
assert.doesNotMatch(JSON.stringify(g),/good_talk/);

const r=buildStateReport({...c,sleep:6,journalThemes:["trabalho"]});assert.equal(r.frequency,6.5);assert.ok(r.proofSeals.some(x=>x.includes("Sono 6")));assert.ok(r.proofSeals.some(x=>x.includes("Diário")));assert.equal(r.trend?.frequency,0.5);
