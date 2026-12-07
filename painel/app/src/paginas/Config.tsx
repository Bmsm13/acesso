import { useCallback, useEffect, useState } from 'react';
import { enviar, pegar } from '../api';
import { useAcao, useConsole } from '../console';
import type { IA, ItemConfig, ListaIAs } from '../tipos';
import { Botao, Campo, Cabecalho, Confirmar, Estado, Interruptor, Modal, Secao } from '../ui';

export default function Config() {
  const acao = useAcao();
  const [itens, setItens] = useState<ItemConfig[] | null>(null);
  const [chave, setChave] = useState('');
  const [trocar, setTrocar] = useState(false);

  const verificar = useCallback(async () => {
    setItens(null);
    const r = await acao(() => pegar<ItemConfig[]>('/api/config'), () => '');
    setItens(r ?? []);
  }, [acao]);

  useEffect(() => { verificar(); }, [verificar]);

  const salvarChave = async () => {
    const r = await acao(() => enviar('/api/config/tailscale', { chave }));
    if (r) { setChave(''); setTrocar(false); verificar(); }
  };

  // o quadro da chave so aparece quando falta, quando ela parou de funcionar (venceu) ou quando pede para trocar
  const itemChave = itens?.find(i => i.nome === 'Chave da API do Tailscale');
  const mostrarChave = trocar || (itemChave !== undefined && !itemChave.ok);

  return (
    <>
      <Cabecalho comando="config --verificar" descricao="se tudo que o kit e o painel precisam está funcionando">
        <Botao onClick={verificar}>verificar de novo</Botao>
      </Cabecalho>

      <Secao titulo="estado">
        <table className="tabela">
          <tbody>
            {itens === null && <tr><td className="mudo">verificando...</td></tr>}
            {itens?.map(i => (
              <tr key={i.nome}>
                <td className="col-nome"><Estado on={i.ok} texto={i.nome} /></td>
                <td className={i.ok ? '' : 'txt-erro'}>
                  {i.valor}
                  {i === itemChave && i.ok && !trocar && <Botao mini className="ao-lado" onClick={() => setTrocar(true)}>trocar</Botao>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Secao>

      {mostrarChave && <Secao titulo="chave da api do tailscale"
        extra={trocar && <Botao mini onClick={() => { setTrocar(false); setChave(''); }}>cancelar</Botao>}>
        <p className="ajuda">
          {itemChave && !itemChave.ok && itemChave.valor.includes('...') ? 'A chave parou de funcionar (venceu?). ' : ''}
          Para tirar PC da rede. Crie em login.tailscale.com › Settings › Keys. Fica só neste PC.
        </p>
        <div className="linha-nota">
          <input type="password" placeholder="tskey-api-..." value={chave} onChange={e => setChave(e.target.value)}
            onKeyDown={e => e.key === 'Enter' && chave && salvarChave()} autoComplete="off" spellCheck={false} />
          <Botao tipo="pri" disabled={!chave.trim()} onClick={salvarChave}>salvar</Botao>
        </div>
      </Secao>}

      <IAnoKit />
      <IAs />
    </>
  );
}

// ------------------------------------------------------------ IAs (analisar e corrigir scripts)
const MODELOS: Record<IA['tipo'], string> = {
  'claude-code': 'haiku', anthropic: 'claude-haiku-5-5', openai: 'gpt-5-mini',
};
const ENDERECOS = [
  ['OpenAI', 'https://api.openai.com/v1'], ['OpenRouter (centenas de modelos)', 'https://openrouter.ai/api/v1'],
  ['Groq', 'https://api.groq.com/openai/v1'], ['DeepSeek', 'https://api.deepseek.com/v1'],
  ['Gemini', 'https://generativelanguage.googleapis.com/v1beta/openai'], ['Ollama (neste PC)', 'http://127.0.0.1:11434/v1'],
  ['LiteLLM das contas 1 e 2', 'http://127.0.0.1:4142/v1'],
];

function IAs() {
  const acao = useAcao();
  const { log } = useConsole();
  const [l, setL] = useState<ListaIAs | null>(null);
  const [form, setForm] = useState<Partial<IA> | null>(null);
  const [tirar, setTirar] = useState<IA | null>(null);
  const [testando, setTestando] = useState('');
  const [soLigadas, setSoLigadas] = useState(false);

  useEffect(() => { pegar<ListaIAs>('/api/ias').then(setL); }, []);
  const pos = (r?: ListaIAs) => r && setL(r);

  const salvar = async () => {
    const r = await acao(() => enviar<ListaIAs & { msg: string }>('/api/ias/salvar', { ia: form }));
    if (r) { pos(r); setForm(null); }
  };
  const [teste, setTeste] = useState<Record<string, { ok: boolean; txt: string }>>({});
  const testar = async (id: string) => {
    setTestando(id);
    try {
      const r = await enviar<{ msg: string }>('/api/ias/testar', { id });
      setTeste(t => ({ ...t, [id]: { ok: true, txt: 'respondeu' } }));
      log(r.msg);
    } catch (e) {
      const m = (e as Error).message;
      setTeste(t => ({ ...t, [id]: { ok: false, txt: m.match(/respondeu (\d{3})|Not logged in|expired|ligar/)?.[0] ?? 'erro' } }));
      log(m, 'erro');
    }
    setTestando('');
  };

  if (!l) return null;
  const grupos = [...new Set(l.ias.map(i => i.grupo ?? 'cadastradas'))];
  const tipo = form?.tipo ?? 'claude-code';
  return (
    <Secao titulo="ias" extra={<Botao mini onClick={() => setForm({ tipo: 'claude-code', nome: '', modelo: 'haiku', conta: l.contas.find(c => c.logado)?.dir })}>+ ia</Botao>}>
      <p className="ajuda">Analisam e corrigem scripts. Ligue as que quer ver na hora de escolher.</p>
      <Interruptor className="filtro-ias" ligado={soLigadas} mudar={setSoLigadas}>mostrar só as ligadas ({l.ias.filter(i => i.ativa).length} de {l.ias.length})</Interruptor>
      <table className="tabela">
        <thead><tr><th className="col-liga">usar</th><th>nome</th><th>modelo</th><th>teste</th><th className="col-acoes" /></tr></thead>
        {grupos.map(g => (
          <tbody key={g}>
            <tr className="grupo-linha"><td colSpan={5}>{g}</td></tr>
            {l.ias.filter(i => (i.grupo ?? 'cadastradas') === g && (!soLigadas || i.ativa)).map(i => (
              <tr key={i.id} className={i.ativa ? '' : 'apagado'}>
                <td className="col-liga">
                  <button className={`chave ${i.ativa ? 'ligada' : ''}`} role="switch" aria-checked={!!i.ativa}
                    title={i.ativa ? 'aparece na hora de escolher' : 'escondida na hora de escolher'}
                    onClick={async () => pos(await acao(() => enviar<ListaIAs & { msg: string }>('/api/ias/ativar', { id: i.id, ativa: !i.ativa }), () => ''))}>
                    <span />
                  </button>
                </td>
                <td>
                  {i.nome}
                  {i.id === l.padrao && <div className="selos"><span className="selo executando">padrão</span></div>}
                </td>
                <td className="mudo">{i.modelo}</td>
                <td>{testando === i.id ? <span className="mudo">testando...</span> : teste[i.id] ? <Estado on={teste[i.id].ok} texto={teste[i.id].txt} /> : <span className="mudo">-</span>}</td>
                <td className="col-acoes">
                  <div className="grade-acoes">
                    <Botao mini disabled={testando === i.id} onClick={() => testar(i.id)}>testar</Botao>
                    <Botao mini disabled={i.id === l.padrao || !i.ativa} title={!i.ativa ? 'ligue antes' : ''} onClick={async () => pos(await acao(() => enviar<ListaIAs & { msg: string }>('/api/ias/padrao', { id: i.id })))}>padrão</Botao>
                    {!i.auto && <Botao mini onClick={() => setForm({ ...i, chave: '' })}>editar</Botao>}
                    {!i.auto && <Botao mini tipo="perigo" onClick={() => setTirar(i)}>excluir</Botao>}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        ))}
      </table>

      <Modal titulo={form?.id ? 'editar ia' : 'nova ia'} aberto={form !== null} fechar={() => setForm(null)}>
        {form && (
          <div className="form">
            <div className="abas">
              {(['claude-code', 'anthropic', 'openai'] as const).map(t => (
                <button key={t} className={tipo === t ? 'ativa' : ''} onClick={() => setForm({ ...form, tipo: t, modelo: MODELOS[t], url: t === 'openai' ? ENDERECOS[0][1] : '' })}>
                  {t === 'claude-code' ? 'claude code deste pc' : t === 'anthropic' ? 'formato anthropic' : 'formato openai'}
                </button>
              ))}
            </div>
            <p className="ajuda">{tipo === 'claude-code' ? 'Sem chave: uma conta do Claude Code já logada aqui.'
              : tipo === 'anthropic' ? 'Chave da Anthropic (sk-ant-...).'
              : 'OpenAI, OpenRouter, Groq, DeepSeek, Gemini, Ollama...'}</p>
            <Campo rotulo="nome" placeholder={tipo === 'claude-code' ? 'Claude (conta 4)' : 'GPT mini'} value={form.nome ?? ''} onChange={e => setForm({ ...form, nome: e.target.value })} />
            {tipo === 'claude-code' ? (
              <label className="campo"><span>conta do claude code</span>
                <select className="seletor largo" value={form.conta ?? ''} onChange={e => setForm({ ...form, conta: e.target.value })}>
                  <option value="">escolha...</option>
                  {l.contas.map(c => <option key={c.dir} value={c.dir}>{c.nome}{c.logado ? '' : ' (não logada)'}</option>)}
                </select>
              </label>
            ) : (
              <>
                {tipo === 'openai' && (
                  <label className="campo"><span>endereço da api</span>
                    <input list="enderecos" value={form.url ?? ''} onChange={e => setForm({ ...form, url: e.target.value })} spellCheck={false} />
                    <datalist id="enderecos">{ENDERECOS.map(([n, u]) => <option key={u} value={u}>{n}</option>)}</datalist>
                  </label>
                )}
                <Campo rotulo={form.id ? 'chave (deixe vazio para manter a atual)' : 'chave da api'} type="password" autoComplete="off"
                  value={form.chave ?? ''} onChange={e => setForm({ ...form, chave: e.target.value })} />
              </>
            )}
            <Campo rotulo="modelo" value={form.modelo ?? ''} onChange={e => setForm({ ...form, modelo: e.target.value })}
              placeholder={MODELOS[tipo]} />
            <div className="acoes">
              <Botao onClick={() => setForm(null)}>cancelar</Botao>
              <Botao tipo="pri" onClick={salvar}>salvar</Botao>
            </div>
          </div>
        )}
      </Modal>
      <Confirmar aberto={tirar !== null} titulo="excluir ia" botao="excluir" texto={<>Excluir <b>{tirar?.nome}</b> (e a chave dela) deste PC?</>}
        nao={() => setTirar(null)} sim={async () => { const t = tirar!; setTirar(null); pos(await acao(() => enviar<ListaIAs & { msg: string }>('/api/ias/remover', { id: t.id }))); }} />
    </Secao>
  );
}

// ------------------------------------------------------------ ia no kit (ajuda quando da erro no PC do cliente)
function IAnoKit() {
  const acao = useAcao();
  const [modo, setModo] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);
  useEffect(() => { pegar<{ menu: { ia?: { modo: string } } }>('/api/menu').then(r => setModo(r.menu.ia?.modo ?? 'desligada')); }, []);
  const trocar = async (m: string) => {
    setSalvando(true);
    const r = await acao(() => enviar<{ msg: string; modo: string }>('/api/menu/ia', { modo: m }), r => `ia no kit: ${r.modo}. ${r.msg}`);
    if (r) setModo(r.modo);
    setSalvando(false);
  };
  if (modo === null) return null;
  // mesmo padrao das IAs: chave liga/desliga. So um modo ligado por vez; desligar todos = "desligada".
  return (
    <Secao titulo="ia no kit" extra={<span className="mudo">publica sozinho · chega ao kit em até 5 min</span>}>
      <p className="ajuda">Ajuda quando algo dá erro no PC do cliente. Uma ligada por vez.</p>
      <table className="tabela">
        <thead><tr><th className="col-liga">usar</th><th>ia</th><th>como funciona</th></tr></thead>
        <tbody>
          <tr className={modo === 'apisfreellm' ? '' : 'apagado'}>
            <td className="col-liga">
              <button className={`chave ${modo === 'apisfreellm' ? 'ligada' : ''}`} role="switch" aria-checked={modo === 'apisfreellm'} disabled={salvando}
                onClick={() => trocar(modo === 'apisfreellm' ? 'desligada' : 'apisfreellm')}><span /></button>
            </td>
            <td>APIsFreeLLM <span className="mudo">· grátis</span></td>
            <td className="mudo">Explica o erro e sugere um comando; só roda se você aceitar.</td>
          </tr>
          <tr className="apagado">
            <td className="col-liga"><button className="chave" role="switch" aria-checked={false} disabled title="falta a chave de API da Anthropic"><span /></button></td>
            <td>Claude pelo bmsm.uk</td>
            <td className="mudo">Falta a chave de API da Anthropic.</td>
          </tr>
        </tbody>
      </table>
    </Secao>
  );
}
