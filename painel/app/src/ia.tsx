import { useEffect, useState } from 'react';
import { enviar, pegar } from './api';
import { useConsole } from './console';
import type { Analise, Correcao, LinhaDiff, ListaIAs } from './tipos';
import { Botao } from './ui';

// Lista de IAs cadastradas (config) para escolher na hora. Vazio = a padrao.
export function useIAs() {
  const [l, setL] = useState<ListaIAs | null>(null);
  useEffect(() => { pegar<ListaIAs>('/api/ias').then(setL, () => setL(null)); }, []);
  return l;
}

export function SeletorIA({ valor, mudar }: { valor: string; mudar: (id: string) => void }) {
  const l = useIAs();
  if (!l) return null;
  if (!l.ias.some(i => i.ativa)) return <span className="mudo">nenhuma IA ligada: config &gt; ias</span>;
  return (
    <select className="seletor" value={valor || l.padrao} onChange={e => mudar(e.target.value)}>
      {l.ias.filter(i => i.ativa).map(i => <option key={i.id} value={i.id}>{i.nome}{i.id === l.padrao ? ' (padrão)' : ''}</option>)}
    </select>
  );
}

type Fonte = { codigo?: string; url?: string; script?: string };

// Analisar (so informa) e, quando ha codigo editavel, corrigir (propoe; vale so se aplicar).
export function PainelIA({ fonte, aplicar }: { fonte: Fonte; aplicar?: (codigo: string) => void }) {
  const { log } = useConsole();
  const [iaId, setIa] = useState('');
  const [rodando, setRodando] = useState<'' | 'analisar' | 'corrigir'>('');
  const [analise, setAnalise] = useState<Analise | null>(null);
  const [pedido, setPedido] = useState('');
  const [correcao, setCorrecao] = useState<Correcao | null>(null);

  const chamar = async (o: 'analisar' | 'corrigir') => {
    setRodando(o);
    log(`${o === 'analisar' ? 'analisando' : 'corrigindo'} com IA... (pode levar 1 minuto)`, 'info');
    try {
      if (o === 'analisar') {
        const r = await enviar<Analise>('/api/ia/analisar', { ...fonte, ia: iaId || undefined });
        setAnalise(r);
        log(`análise de ${r.ia}: risco ${r.risco}`, r.risco === 'alto' ? 'erro' : 'ok');
      } else {
        const r = await enviar<Correcao>('/api/ia/corrigir', { ...fonte, pedido, ia: iaId || undefined });
        setCorrecao(r);
        log(`${r.ia} propôs ${r.diff.filter(l => l.t === '+' || l.t === '-').length} linhas de mudança`, 'info');
      }
    } catch (e) {
      log((e as Error).message, 'erro');
    }
    setRodando('');
  };

  return (
    <div className="painel-ia">
      <div className="linha-ia">
        <SeletorIA valor={iaId} mudar={setIa} />
        <Botao disabled={!!rodando} onClick={() => chamar('analisar')}>{rodando === 'analisar' ? 'analisando...' : 'analisar com ia'}</Botao>
      </div>

      {analise && <VerAnalise a={analise} />}

      {aplicar && (
        <>
          <div className="linha-ia">
            <input placeholder="pedir à IA: ex. tira a parte que desliga o antivírus" value={pedido}
              onChange={e => setPedido(e.target.value)} onKeyDown={e => e.key === 'Enter' && pedido.trim() && chamar('corrigir')} spellCheck={false} />
            <Botao disabled={!!rodando || !pedido.trim()} onClick={() => chamar('corrigir')}>{rodando === 'corrigir' ? 'corrigindo...' : 'corrigir com ia'}</Botao>
          </div>
          {correcao && (
            <div className="correcao">
              <p><span className="mudo">{correcao.ia}:</span> {correcao.explicacao}</p>
              <Diff linhas={correcao.diff} />
              <div className="acoes">
                <Botao onClick={() => setCorrecao(null)}>descartar</Botao>
                <Botao tipo="pri" disabled={!correcao.diff.length} onClick={() => { aplicar(correcao.codigo); setCorrecao(null); setPedido(''); log('correção aplicada no editor (falta salvar)', 'info'); }}>aplicar no editor</Botao>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}

export function VerAnalise({ a }: { a: Analise }) {
  return (
    <div className={`analise risco-${a.risco}`}>
      <div className="analise-cab"><b>risco {a.risco}</b><span className="mudo">· {a.ia} · só informa, a decisão é sua</span></div>
      <p>{a.resumo}</p>
      {a.faz.length > 0 && <><h4>o que faz</h4><ul>{a.faz.map((f, i) => <li key={i}>{f}</li>)}</ul></>}
      {a.atencao.length > 0 && (
        <>
          <h4>atenção</h4>
          <ul className="atencao">{a.atencao.map((x, i) => <li key={i}><code>{x.trecho}</code><span>{x.motivo}</span></li>)}</ul>
        </>
      )}
    </div>
  );
}

export function Diff({ linhas }: { linhas: LinhaDiff[] }) {
  if (!linhas.length) return <p className="mudo">sem mudanças</p>;
  return (
    <pre className="diff">
      {linhas.map((l, i) => (
        <div key={i} className={`d d${l.t === '+' ? 'mais' : l.t === '-' ? 'menos' : l.t === '@' ? 'trecho' : 'igual'}`}>
          <span className="sinal">{l.t === '@' ? '' : l.t}</span>{l.t === '@' ? l.l : l.l || ' '}
        </div>
      ))}
    </pre>
  );
}
