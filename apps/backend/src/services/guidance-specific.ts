import { factorLabel, isNegativeFactor } from "../lib/checkin-factors";
export type GuidanceContext={mood:number;energy:number;goal?:string;goalProgress?:number;intention?:string;wantsToFeel?:string;sleep?:number|null;factors?:string[];emotions?:string[];history?:Array<{mood:number;energy:number;factors?:string[]}>;journalThemes?:string[];journalEmotions?:string[];note?:string};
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

export function buildStateReport(c:GuidanceContext){
 const frequency=Math.round(((c.mood+c.energy)/2)*10)/10;
 const combination=c.mood>=7&&c.energy>=7?"frequencia_alta":c.mood<5&&c.energy>=7?"agitacao":c.mood>=7&&c.energy<5?"calma_cansada":c.mood<5&&c.energy<5?"letargia":"equilibrio";
 const labels:any={frequencia_alta:"Frequência alta — zona positiva",agitacao:"Agitação — energia sem direção",calma_cansada:"Calma cansada",letargia:"Letargia — euforia paralisante",equilibrio:"Equilíbrio positivo em construção"};
 const prev=(c.history||[]).slice(1);
 const avg=(xs:number[])=>xs.length?xs.reduce((a,b)=>a+b,0)/xs.length:null;
 const pm=avg(prev.map(x=>x.mood)),pe=avg(prev.map(x=>x.energy));
 const trend=pm==null||pe==null?null:{mood:Math.round((c.mood-pm)*10)/10,energy:Math.round((c.energy-pe)*10)/10,frequency:Math.round((frequency-(pm+pe)/2)*10)/10};
 const up=new Map<string,number>(),down=new Map<string,number>();
 for(const h of c.history||[]){const f=(h.mood+h.energy)/2;for(const fct of h.factors||[]){const m=f>=7?up:f<5?down:null;if(m)m.set(fct,(m.get(fct)||0)+1);}}
 const top=(m:Map<string,number>)=>[...m.entries()].sort((a,b)=>b[1]-a[1]).slice(0,3).map(([k])=>human(k));
 const proofSeals=[`Humor ${c.mood}/10`,`Energia ${c.energy}/10`,`Frequência ${String(frequency).replace(".",",")}/10`];
 if(c.sleep!=null)proofSeals.push(`Sono ${c.sleep}/10`);
 const factor=human(c.factors?.find(Boolean)); if(factor)proofSeals.push(factor);
 const emotion=human(c.emotions?.find(Boolean)); if(emotion)proofSeals.push(emotion);
 if(clean(c.goal))proofSeals.push(clean(c.goal));
 if(clean(c.wantsToFeel))proofSeals.push(`Quer sentir: ${clean(c.wantsToFeel)}`);
 const theme=human(c.journalThemes?.find(Boolean)); if(theme)proofSeals.push(`Diário: ${theme}`);
 return {frequency,combination,combinationLabel:labels[combination],trend,factorsUp:top(up),factorsDown:top(down),proofSeals:[...new Set(proofSeals)].slice(0,8),initialPattern:(c.history||[]).length<3,label:(c.history||[]).length<3?"Padrão inicial das suas respostas, ainda te conhecendo":"Seu padrão, a partir dos seus registros"};
}
