import { factorLabel, isNegativeFactor } from "../lib/checkin-factors";
export type GuidanceContext={mood:number;energy:number;goal?:string;intention?:string;factors?:string[];emotions?:string[];history?:Array<{mood:number;energy:number}>;note?:string};
const clean=(s?:string)=>s?.trim().slice(0,120)||"";
const human=(s?:string)=>{const v=clean(s);if(!v)return "";const label=factorLabel(v);return label!==v?label:v.replace(/[_-]+/g," ").replace(/\b\w/g,(ch)=>ch.toUpperCase());};
export function specificFallback(c:GuidanceContext){
 const avg=(c.mood+c.energy)/2, gap=Math.abs(c.mood-c.energy);
 const prev=c.history?.[1]; const delta=prev?` Contra o registro anterior (${prev.mood}/${prev.energy}), humor ${c.mood-prev.mood>=0?"+":""}${c.mood-prev.mood} e energia ${c.energy-prev.energy>=0?"+":""}${c.energy-prev.energy}.`:" Este é seu ponto de partida registrado.";
 const goal=clean(c.goal)||"seu objetivo escolhido no começo"; const factorId=c.factors?.find(Boolean); const factor=human(factorId); const emotion=human(c.emotions?.find(Boolean));
 const headline=avg>=7?`Humor ${c.mood} e energia ${c.energy}: janela aberta para ${goal}`:c.energy<c.mood?`Humor ${c.mood}, energia ${c.energy}: vontade maior que bateria`:`Humor ${c.mood}, energia ${c.energy}: corpo pede direção gentil`;
 const diagnosis=`Sua média é ${avg.toFixed(1).replace(".",",")}/10, com diferença de ${gap} entre humor e energia.${delta}${factor?` Você marcou “${factor}” como fator de hoje.`:""}${emotion?` A emoção registrada foi ${emotion}.`:""} Para ${goal}, o próximo passo cabe no estado de agora, sem esperar virar outro dia.`;
 const mins=avg>=7?15:c.energy<=4?5:10;
 const title=avg>=7?`Avançar ${mins} min em “${goal}” agora`:c.energy<=4?`Recuperar energia por ${mins} min antes de “${goal}”`:`Dar um passo de ${mins} min em “${goal}”`;
 const why=`Com humor ${c.mood}/10 e energia ${c.energy}/10${factor?` e “${factor}” ${isNegativeFactor(factorId||"")?"pesando":"presente"} hoje`:""}, ${mins} minutos é o tamanho que seu estado sustenta sem virar cobrança.`;
 return {headline,diagnosis,freshAction:{title,why,estimatedMinutes:mins,focusTag:avg>=7?"foco":"energia",canSaveAsObjective:false}};
}
export function isSpecificGuidance(g:any,c:GuidanceContext){
 const text=`${g?.headline||""} ${g?.diagnosis||""} ${g?.freshAction?.title||""} ${g?.freshAction?.why||""}`;
 const banned=/passo gentil|momento perfeito|objetivo principal|pausa ativa|aproveite esse estado|vale mais que esperar/i;
 const anchors=[clean(c.goal),...(c.factors||[]).map(human),...(c.emotions||[]).map(human)].filter(x=>x.length>2);
 return !banned.test(text)&&text.includes(String(c.mood))&&text.includes(String(c.energy))&&(anchors.length===0||anchors.some(a=>text.toLowerCase().includes(a.toLowerCase().slice(0,24))));
}
