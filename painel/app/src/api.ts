// Fala com o painel.py. Toda resposta de erro vem como {erro: "..."}.
async function tratar<T>(r: Response): Promise<T> {
  const j = await r.json().catch(() => ({ erro: `HTTP ${r.status}` }));
  if (!r.ok) throw Object.assign(new Error(j.erro || `HTTP ${r.status}`), { status: r.status, dados: j });
  return j as T;
}

export const pegar = <T>(rota: string) => fetch(rota).then(r => tratar<T>(r));

export const enviar = <T = { msg: string }>(rota: string, dados: unknown) =>
  fetch(rota, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(dados),
  }).then(r => tratar<T>(r));

export function quando(iso: string): string {
  if (!iso) return '-';
  const min = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (min < 2) return 'agora';
  if (min < 60) return `${min} min`;
  const h = Math.round(min / 60);
  if (h < 24) return `${h} h`;
  const d = Math.round(h / 24);
  return d === 1 ? '1 dia' : `${d} dias`;
}
