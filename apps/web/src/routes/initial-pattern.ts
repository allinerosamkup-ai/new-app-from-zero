import { humanizeCode } from "../lib/humanize";
export function buildInitialPattern(history:any[],goals:any[]){
 const latest=history[history.length-1]; const goal=goals?.[0]?.title;
 if(!latest) return {title:"Seu padrão começa no primeiro registro",body:goal?`Seu objetivo já está guardado: “${goal}”. Faça o primeiro registro rápido e esta tela nasce preenchida com seus números.`:"Faça o primeiro registro rápido e esta tela nasce preenchida com seus números, objetivo e fatores.",missing:3};
 const avg=((latest.humor+latest.energia)/2).toFixed(1).replace(".",",");
 const factors=(latest.factors||[]).filter(Boolean).slice(0,4); const emotions=(latest.emotions||[]).filter(Boolean).slice(0,3);
 return {title:`Seu padrão está nascendo: média ${avg}/10`,body:`Começou com humor ${latest.humor}/10 e energia ${latest.energia}/10${goal?`, ligado a “${goal}”`:""}${factors.length?`. Cruzando o que você contou — fatores: ${factors.map((f:string)=>humanizeCode(f)).join(", ")}${emotions.length?`; emoções: ${emotions.map((e:string)=>humanizeCode(e)).join(", ")}`:""}`:""}. Faltam ${Math.max(0,3-history.length)} registro(s) para comparação firme — mas sua tela já não está vazia.`,missing:Math.max(0,3-history.length)};
}
