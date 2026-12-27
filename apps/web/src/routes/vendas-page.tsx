// Página de vendas da Airia — copy pt-BR/en, sem promessas médicas.
// Posicionamento: o algoritmo lê humor e energia; a IA traduz e direciona o dia.
import { Link } from "react-router-dom";
import { useLocalizedCopy } from "../i18n";

export function VendasPage() {
  const l = useLocalizedCopy();
  return (
    <main className="vendas-page">
      <p style={{ fontWeight: 900, letterSpacing: ".08em", textTransform: "uppercase", fontSize: 12 }}>Airia</p>
      <h1>{l("Entenda seu dia em menos de um minuto", "Understand your day in under a minute")}</h1>
      <p>{l("Você conta como está. O algoritmo da Airia lê seu humor e sua energia, cruza com o que você escreveu no diário, falou e fez — e a inteligência artificial traduz tudo isso em uma direção clara para o seu dia: criar e manifestar quando você está fluindo, aliviar quando a energia cai.", "You say how you feel. Airia's algorithm reads your mood and energy, crosses it with what you wrote, said and did — and AI turns it into a clear direction for your day.")}</p>
      <p><Link className="vendas-cta" to="/comecar">{l("Começar meus 14 dias grátis", "Start my 14 free days")}</Link></p>
      <h2>{l("Como funciona", "How it works")}</h2>
      <div className="vendas-card">
        <ul>
          <li>{l("Check-in separado e rápido: menos de 1 minuto, sem ficar mexendo no resultado — ele aparece só depois que você conclui.", "Separate, quick check-in: under 1 minute, result only after you finish.")}</li>
          <li>{l("Frequência de verdade: não é só um número que você marca. A média integra check-in, diário, voz e suas ações no app.", "Real frequency: the average integrates check-in, journal, voice and actions.")}</li>
          <li>{l("Gráfico de equilíbrio: humor e energia ao longo dos dias, com o mascote mostrando seu estado: Alta, Fluindo, Estável, Agitada, Baixa ou Pausa.", "Balance chart: mood and energy over days, with the mascot showing your state.")}</li>
          <li>{l("Direção do dia: uma próxima ação concreta, no tamanho que o seu estado de hoje comporta.", "Direction for the day: one concrete next action, sized to today's state.")}</li>
          <li>{l("Diário e objetivos vivos: o que você escreve vira padrão, e o padrão vira decisão melhor amanhã.", "Living journal and goals: what you write becomes a pattern, and patterns become better decisions.")}</li>
        </ul>
      </div>
      <h2>{l("Para quem é", "Who it is for")}</h2>
      <p>{l("Para quem manifesta, cria e trabalha com a própria energia — e já percebeu que forçar no dia errado custa caro. A Airia não manda você pensar positivo: ela lê o seu estado e direciona o dia a partir dele.", "For people who manifest, create and work with their own energy.")}</p>
      <h2>{l("Preço simples", "Simple pricing")}</h2>
      <div className="vendas-card">
        <p className="vendas-preco">{l("14 dias grátis", "14 days free")}</p>
        <p>{l("Depois, R$ 29,90/mês ou R$ 199/ano. Sem taxa escondida, cancele quando quiser.", "Then R$ 29.90/month or R$ 199/year. Cancel anytime.")}</p>
        <p><Link className="vendas-cta" to="/comecar">{l("Começar agora", "Start now")}</Link></p>
      </div>
      <h2>{l("Perguntas frequentes", "FAQ")}</h2>
      <div className="vendas-card">
        <p>{l("A Airia substitui terapia ou tratamento? Não. A Airia é uma ferramenta de autoconhecimento e organização do dia a partir do seu estado. Ela não diagnostica, não trata e não promete resultados de saúde.", "Does Airia replace therapy or treatment? No. It does not diagnose, treat or promise health outcomes.")}</p>
        <p>{l("Preciso fazer check-in todo dia? O check-in leva menos de um minuto e é ele que alimenta a leitura do seu estado. Quanto mais dias, mais precisa fica a média — junto com diário, voz e ações.", "Daily check-in takes under a minute and feeds your state reading.")}</p>
        <p>{l("Posso cancelar? Pode, quando quiser, sem multa. Os 14 dias grátis não pedem compromisso.", "Can I cancel? Anytime, no penalty.")}</p>
      </div>
    </main>
  );
}
export default VendasPage;
