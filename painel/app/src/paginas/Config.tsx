import { useCallback, useEffect, useState } from 'react';
import { enviar, pegar } from '../api';
import { useAcao } from '../console';
import type { ItemConfig } from '../tipos';
import { Botao, Cabecalho, Estado, Secao } from '../ui';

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
    </>
  );
}
