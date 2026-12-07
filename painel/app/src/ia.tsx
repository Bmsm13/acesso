import { useEffect, useRef, useState } from 'react';
import { enviar, pegar } from './api';
import { useConsole } from './console';
import type { Analise, Correcao, LinhaDiff, ListaIAs } from './tipos';
import { Alertas, Botao } from './ui';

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

// ------------------------------------------------------------ chat com a IA (modal grande)
// Esquerda: o codigo (editavel) e as mudancas desde que abriu. Direita: a conversa.
// Quando a IA propoe mudanca, aparece o diff na mensagem com [aplicar]. Nada vale ate "usar".
type Msg = { papel: 'voce' | 'ia'; texto: string; ia?: string; codigo?: string | null; diff?: LinhaDiff[]; aplicada?: boolean; erro?: boolean };

const ATALHOS = {
  script: ['o que este script faz?', 'tem algo perigoso aqui?', 'comenta cada parte em português', 'deixa mais seguro sem mudar o que ele faz'],
  novo: ['limpar cache e cookies do Chrome e do Edge', 'listar programas instalados e salvar na Área de Trabalho', 'resetar o Windows Update', 'instalar 7-Zip, Chrome e VLC pelo winget'],
  menu: ['explica como está o menu', 'cria um submenu "Rede" com uma sequência', 'esconde as opções que não uso', 'põe o diagnóstico para rodar depois da limpeza'],
};

export function ChatIA({ aberto, fechar, titulo, carregar, botaoUsar, usar, modo = 'script' }: {
  aberto: boolean; fechar: () => void; titulo: string; modo?: 'script' | 'menu';
  carregar: () => Promise<string>;
  botaoUsar?: string;
  usar?: (codigo: string, confirmado: boolean) => Promise<void>;   // erro 409 com dados.alertas = pede confirmacao
}) {
  const { log } = useConsole();
  const [original, setOriginal] = useState<string | null>(null);
  const [codigo, setCodigo] = useState('');
  const [aba, setAba] = useState<'codigo' | 'mudancas'>('codigo');
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [texto, setTexto] = useState('');
  const [iaId, setIa] = useState('');
  const [pensando, setPensando] = useState(false);
  const [alertas, setAlertas] = useState<string[] | null>(null);
  const [usando, setUsando] = useState(false);
  const fim = useRef<HTMLDivElement>(null);

  const carregarRef = useRef(carregar);
  carregarRef.current = carregar;
  useEffect(() => {   // so quando abre: o que estiver na tela naquele momento
    if (!aberto) return;
    setOriginal(null); setMsgs([]); setTexto(''); setAba('codigo'); setAlertas(null);
    carregarRef.current().then(c => { setOriginal(c); setCodigo(c); }, e => { setOriginal(''); setCodigo(''); log((e as Error).message, 'erro'); });
  }, [aberto, log]);
  useEffect(() => { fim.current?.scrollIntoView({ block: 'end' }); }, [msgs, pensando]);
  useEffect(() => {
    if (!aberto) return;
    const tecla = (e: KeyboardEvent) => e.key === 'Escape' && fechar();
    window.addEventListener('keydown', tecla);
    return () => window.removeEventListener('keydown', tecla);
  }, [aberto, fechar]);

  const mandar = async (m = texto) => {
    m = m.trim();
    if (!m || pensando) return;
    const hist = msgs.filter(x => !x.erro).map(x => ({ papel: x.papel, texto: x.texto }));
    setMsgs(l => [...l, { papel: 'voce', texto: m }]); setTexto(''); setPensando(true);
    try {
      const r = await enviar<{ ia: string; texto: string; codigo: string | null; diff: LinhaDiff[] }>('/api/ia/chat', { codigo, historico: hist, mensagem: m, ia: iaId || undefined, modo });
      setMsgs(l => [...l, { papel: 'ia', texto: r.texto, ia: r.ia, codigo: r.codigo, diff: r.diff }]);
    } catch (e) {
      setMsgs(l => [...l, { papel: 'ia', texto: (e as Error).message, erro: true }]);
    }
    setPensando(false);
  };

  const aplicar = (i: number) => {
    const m = msgs[i];
    if (!m.codigo) return;
    setCodigo(m.codigo); setAba('mudancas');
    setMsgs(l => l.map((x, j) => (j === i ? { ...x, aplicada: true } : x)));
  };

  const fazerUsar = async (confirmado = false) => {
    if (!usar) return;
    setUsando(true);
    try { await usar(codigo, confirmado); setAlertas(null); fechar(); }
    catch (e) {
      const err = e as Error & { status?: number; dados?: { alertas?: string[] } };
      if (err.status === 409 && err.dados?.alertas) setAlertas(err.dados.alertas); else log(err.message, 'erro');
    }
    setUsando(false);
  };

  if (!aberto) return null;
  const mudou = original !== null && codigo !== original;
  const mudancas = original !== null ? diffLocal(original, codigo) : [];
  return (
    <div className="modal-fundo" onMouseDown={fechar}>
      <div className="modal chat-modal" onMouseDown={e => e.stopPropagation()} role="dialog" aria-label={titulo}>
        <header>
          <h2>chat com ia · {titulo}</h2>
          <div className="chat-cab">
            <span className="mudo">ia que responde:</span>
            <SeletorIA valor={iaId} mudar={setIa} />
            <button className="fechar" onClick={fechar}>esc</button>
          </div>
        </header>
        <div className="chat-corpo">
          <section className="chat-codigo">
            <div className="abas">
              <button className={aba === 'codigo' ? 'ativa' : ''} onClick={() => setAba('codigo')}>código</button>
              <button className={aba === 'mudancas' ? 'ativa' : ''} onClick={() => setAba('mudancas')}>
                mudanças {mudou && <b className="txt-alerta">({mudancas.filter(l => l.t === '+' || l.t === '-').length})</b>}
              </button>
            </div>
            {original === null ? <p className="mudo">carregando...</p>
              : aba === 'codigo'
                ? <textarea className="editor chat-editor" value={codigo} onChange={e => setCodigo(e.target.value)} spellCheck={false} />
                : <Diff linhas={mudancas} />}
          </section>

          <section className="chat-conversa">
            <div className="chat-msgs">
              {!msgs.length && (
                <div className="chat-vazio">
                  <p className="mudo">{modo === 'script' && original === '' ? 'Script novo: descreva o que ele deve fazer (ex.: "um script que limpa o cache do Chrome"). A IA escreve em PowerShell, comentado em português, e você ajusta conversando. Escolha a IA no alto, à direita.' : modo === 'menu' ? 'Peça em português: "cria um submenu X com o script Y, depois roda o Z". O painel confere se o menu proposto é válido antes de mostrar.' : 'Pergunte sobre o script ou peça mudanças.'} A IA só propõe: cada mudança aparece com [aplicar], e nada vale até você clicar em "{botaoUsar ?? 'usar'}".</p>
                  <div className="atalhos-chat">{ATALHOS[modo === 'script' && original === '' ? 'novo' : modo].map(a => <button key={a} onClick={() => mandar(a)}>{a}</button>)}</div>
                </div>
              )}
              {msgs.map((m, i) => (
                <div key={i} className={`msg ${m.papel} ${m.erro ? 'erro' : ''}`}>
                  <div className="quem">{m.papel === 'voce' ? 'você' : m.ia ?? 'ia'}</div>
                  <div className="fala">{m.texto}</div>
                  {m.codigo && m.diff && (
                    <div className="proposta">
                      <Diff linhas={m.diff} />
                      <div className="acoes">
                        {m.aplicada ? <span className="verde">aplicada no código</span>
                          : <Botao mini tipo="pri" onClick={() => aplicar(i)}>aplicar</Botao>}
                      </div>
                    </div>
                  )}
                </div>
              ))}
              {pensando && <div className="msg ia"><div className="quem">ia</div><div className="fala mudo">pensando<span className="cursor">_</span></div></div>}
              <div ref={fim} />
            </div>
            <div className="chat-entrada">
              <textarea placeholder="pergunte ou peça uma mudança (Enter manda, Shift+Enter quebra linha)" value={texto} rows={2}
                onChange={e => setTexto(e.target.value)} spellCheck={false}
                onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); mandar(); } }} />
              <Botao tipo="pri" disabled={pensando || !texto.trim()} onClick={() => mandar()}>mandar</Botao>
            </div>
          </section>
        </div>

        {alertas && (
          <div className="chat-alertas">
            <Alertas lista={alertas} />
            <div className="acoes"><Botao onClick={() => setAlertas(null)}>cancelar</Botao><Botao tipo="perigo" onClick={() => fazerUsar(true)}>salvar mesmo assim</Botao></div>
          </div>
        )}
        <footer className="chat-rodape">
          <span className="mudo">{mudou ? 'o código mudou desde que abriu' : 'sem mudanças'}</span>
          <div className="acoes">
            <Botao onClick={fechar}>{usar ? 'fechar sem usar' : 'fechar'}</Botao>
            {usar && <Botao tipo="pri" disabled={!mudou || usando} onClick={() => fazerUsar()}>{usando ? 'salvando...' : botaoUsar ?? 'usar'}</Botao>}
          </div>
        </footer>
      </div>
    </div>
  );
}

// diff simples por linhas (LCS), so para a aba "mudancas"
function diffLocal(a: string, b: string): LinhaDiff[] {
  const x = a.split('\n'), y = b.split('\n');
  if (x.length * y.length > 4_000_000) return [{ t: '@', l: 'arquivo grande demais para comparar aqui' }];
  const n = x.length, m = y.length, t: number[][] = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) t[i][j] = x[i] === y[j] ? t[i + 1][j + 1] + 1 : Math.max(t[i + 1][j], t[i][j + 1]);
  const out: LinhaDiff[] = [];
  let i = 0, j = 0;
  while (i < n || j < m) {
    if (i < n && j < m && x[i] === y[j]) { out.push({ t: ' ', l: x[i] }); i++; j++; }
    else if (j < m && (i >= n || t[i][j + 1] >= t[i + 1][j])) { out.push({ t: '+', l: y[j] }); j++; }
    else { out.push({ t: '-', l: x[i] }); i++; }
  }
  // so as linhas mudadas e 3 de contexto em volta
  const perto = new Set<number>();
  out.forEach((l, k) => { if (l.t !== ' ') for (let d = -3; d <= 3; d++) perto.add(k + d); });
  const r: LinhaDiff[] = [];
  out.forEach((l, k) => { if (perto.has(k)) { if (r.length && !perto.has(k - 1)) r.push({ t: '@', l: '...' }); r.push(l); } });
  return r;
}
