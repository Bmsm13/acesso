import { useEffect, useRef, useState } from 'react';
import { enviar } from './api';
import { useConsole } from './console';
import { Botao } from './ui';

// Roda o script num Windows descartavel do GitHub (workflow testar-script) e mostra a saida.
// Sem teclado: o que pede resposta da erro. Leva 1 a 3 minutos.
type Estado = { status: string; conclusion: string | null; url: string; saida: string };

export function TesteWindows({ alvo, sujo }: { alvo: { script?: string; url?: string }; sujo?: boolean }) {
  const { log } = useConsole();
  const [id, setId] = useState<number | null>(null);
  const [est, setEst] = useState<Estado | null>(null);
  const [inicio, setInicio] = useState(0);
  const [agora, setAgora] = useState(0);
  const [pedindo, setPedindo] = useState(false);
  const vivo = useRef(true);
  useEffect(() => () => { vivo.current = false; }, []);

  useEffect(() => {
    if (!id || est?.status === 'completed') return;
    const t = setInterval(async () => {
      setAgora(Date.now());
      try {
        const r = await enviar<Estado>('/api/teste/estado', { id });
        if (!vivo.current) return;
        setEst(r);
        if (r.status === 'completed') log(`teste no windows: ${r.conclusion === 'success' ? 'passou' : 'falhou'}`, r.conclusion === 'success' ? 'ok' : 'erro');
      } catch (e) { log((e as Error).message, 'erro'); }
    }, 5000);
    return () => clearInterval(t);
  }, [id, est?.status, log]);

  const rodar = async () => {
    setPedindo(true); setEst(null); setId(null);
    try {
      const r = await enviar<{ id: number; msg: string }>('/api/teste/rodar', alvo);
      setId(r.id); setInicio(Date.now()); setAgora(Date.now()); log(r.msg, 'info');
    } catch (e) { log((e as Error).message, 'erro'); }
    setPedindo(false);
  };

  const fim = est?.status === 'completed';
  const passou = est?.conclusion === 'success';
  const seg = Math.round(((fim ? agora : agora) - inicio) / 1000);
  return (
    <div className="teste-win">
      <div className="linha-ia">
        <Botao disabled={pedindo || (!!id && !fim) || sujo} title={sujo ? 'salve antes: o teste roda o que está publicado' : ''} onClick={rodar}>
          {pedindo ? 'pedindo...' : id && !fim ? 'testando...' : 'testar no windows'}
        </Botao>
        <span className="mudo">
          {sujo ? 'salve antes de testar' : !id ? 'roda num Windows descartável do GitHub (1 a 3 min), sem teclado'
            : !fim ? `${est?.status === 'in_progress' ? 'rodando' : 'na fila'} · ${seg}s` : ''}
        </span>
        {fim && <b className={passou ? 'verde' : 'txt-erro'}>{passou ? 'passou' : 'falhou'}</b>}
        {est?.url && <a href={est.url} target="_blank" rel="noreferrer">ver no github</a>}
      </div>
      {fim && est?.saida && (
        <pre className="saida-teste">
          {est.saida.split('\n').map((l, i) => (
            <div key={i} className={/^=== (SINTAXE: OK|FIM: codigo de saida 0)/.test(l) ? 'verde' : /ERRO|PAROU|Exception|NonInteractive|=== FIM: codigo de saida [^0]/i.test(l) ? 'txt-erro' : l.startsWith('===') ? 'azul' : ''}>{l || ' '}</div>
          ))}
        </pre>
      )}
    </div>
  );
}
