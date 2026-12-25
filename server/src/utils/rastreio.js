/* Código e link de rastreio digitados pelo admin ao marcar o pedido como enviado.
   Eles aparecem na página do pedido e no e-mail "Pedido enviado", então o servidor só aceita:
   - código: letras, números e traço, até 40 caracteres (ex.: AA123456789BR);
   - link: endereço http:// ou https:// completo, até 500 caracteres, sem espaços.
   Vazio vale como "não informado" (o valor que já estava no pedido continua). */

const CODIGO = /^[A-Za-z0-9][A-Za-z0-9-]{0,39}$/;

export function validarRastreio({ tracking_code, tracking_url } = {}) {
  const codigo = tracking_code === undefined || tracking_code === null ? '' : String(tracking_code).trim();
  const link = tracking_url === undefined || tracking_url === null ? '' : String(tracking_url).trim();

  if (codigo && !CODIGO.test(codigo)) {
    return { ok: false, mensagem: 'Código de rastreio inválido: use só letras, números e traço (até 40 caracteres).' };
  }

  if (link) {
    let url = null;
    try { url = new URL(link); } catch (e) { url = null; }
    if (!url || !['http:', 'https:'].includes(url.protocol) || /\s/.test(link) || link.length > 500 || !url.hostname.includes('.')) {
      return { ok: false, mensagem: 'Link de rastreio inválido: cole o endereço completo, começando com https:// (até 500 caracteres).' };
    }
  }

  return { ok: true, codigo: codigo || null, url: link || null };
}
