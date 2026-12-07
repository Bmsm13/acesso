import { useCallback, useEffect, useState } from 'react';
import { enviar, pegar } from '../api';
import { useAcao, useConsole } from '../console';
import type { IA, ItemConfig, ListaIAs } from '../tipos';
import { Botao, Campo, Cabecalho, Confirmar, Estado, Modal, Secao } from '../ui';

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
          {itemChave && !itemChave.ok && itemChave.valor.includes('...') ? 'A chave salva parou de funcionar (pode ter vencido). ' : ''}
          Necessária para tirar um PC da rede. Crie em login.tailscale.com, Settings, Keys, Generate API key, e cole aqui.
          Fica só neste PC, em ~/.local/share/bmsm-kit/tailscale.env (permissão 600), fora do repositório. Nunca aparece de volta na tela.
        </p>
        <div className="linha-nota">
          <input type="password" placeholder="tskey-api-..." value={chave} onChange={e => setChave(e.target.value)}
            onKeyDown={e => e.key === 'Enter' && chave && salvarChave()} autoComplete="off" spellCheck={false} />
          <Botao tipo="pri" disabled={!chave.trim()} onClick={salvarChave}>salvar</Botao>
        </div>
      </Secao>}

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
  const tipo = form?.tipo ?? 'claude-code';
  return (
    <Secao titulo="ias" extra={<Botao mini onClick={() => setForm({ tipo: 'claude-code', nome: '', modelo: 'haiku', conta: l.contas.find(c => c.logado)?.dir })}>+ ia</Botao>}>
      <p className="ajuda">Usadas para analisar e corrigir scripts (telas menu do kit e scripts). Só informam e propõem: quem decide é você.
        Chaves ficam só neste PC, em ~/.local/share/bmsm-kit/ias.json (600), e nunca voltam inteiras para a tela.
        Aparecem sozinhas (automática): cada conta do Claude Code logada neste PC e os modelos das contas 1 e 2, pelo LiteLLM local, que o painel liga quando precisa.</p>
      <table className="tabela">
        <thead><tr><th>nome</th><th>origem</th><th>modelo</th><th>teste</th><th className="col-acoes" /></tr></thead>
        <tbody>
          {!l.ias.length && <tr><td colSpan={4} className="mudo">nenhuma: use + ia. O jeito sem chave é o Claude Code deste PC.</td></tr>}
          {l.ias.map(i => (
            <tr key={i.id}>
              <td>
                {i.nome}
                <div className="selos">
                  {i.id === l.padrao && <span className="selo executando">padrão</span>}
                  {i.auto && <span className="selo">automática</span>}
                </div>
              </td>
              <td className="mudo">{i.tipo === 'claude-code' ? `claude code · ${(l.contas.find(c => c.dir === i.conta)?.nome ?? '').replace(/conta(\d)/, 'conta $1')}` : i.url?.includes('127.0.0.1:4142') ? 'litellm local' : `${i.tipo} · ${i.url?.replace(/^https?:\/\//, '')}`}</td>
              <td>{i.modelo}</td>
              <td>{testando === i.id ? <span className="mudo">testando...</span> : teste[i.id] ? <Estado on={teste[i.id].ok} texto={teste[i.id].txt} /> : <span className="mudo">-</span>}</td>
              <td className="col-acoes">
                <div className="grade-acoes">
                  <Botao mini disabled={testando === i.id} onClick={() => testar(i.id)}>testar</Botao>
                  <Botao mini disabled={i.id === l.padrao} onClick={async () => pos(await acao(() => enviar<ListaIAs & { msg: string }>('/api/ias/padrao', { id: i.id })))}>padrão</Botao>
                  <Botao mini disabled={!!i.auto} title={i.auto ? 'automática: vem da conta, não se edita' : ''} onClick={() => setForm({ ...i, chave: '' })}>editar</Botao>
                  <Botao mini tipo="perigo" disabled={!!i.auto} title={i.auto ? 'automática: some se a conta sair do PC' : ''} onClick={() => setTirar(i)}>tirar</Botao>
                </div>
              </td>
            </tr>
          ))}
        </tbody>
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
            <p className="ajuda">{tipo === 'claude-code' ? 'Sem chave: usa uma conta do Claude Code já logada aqui, pela assinatura. Contas 1 e 2 ficam de fora (não falam com a Anthropic).'
              : tipo === 'anthropic' ? 'Chave da Anthropic (sk-ant-...) ou de serviço compatível com o formato Anthropic.'
              : 'Qualquer serviço no formato OpenAI: OpenAI, OpenRouter, Groq, DeepSeek, Gemini, Ollama, o LiteLLM das contas 1 e 2...'}</p>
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
      <Confirmar aberto={tirar !== null} titulo="tirar ia" botao="tirar" texto={<>Tirar <b>{tirar?.nome}</b> (e a chave dela, se tiver) deste PC?</>}
        nao={() => setTirar(null)} sim={async () => { const t = tirar!; setTirar(null); pos(await acao(() => enviar<ListaIAs & { msg: string }>('/api/ias/remover', { id: t.id }))); }} />
    </Secao>
  );
}
