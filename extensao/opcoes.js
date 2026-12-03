const campo = document.getElementById('token');
const msg = document.getElementById('msg');
chrome.storage.local.get('token').then(({ token }) => { if (token) campo.value = token; });
document.getElementById('salvar').addEventListener('click', async () => {
  const token = campo.value.trim();
  await chrome.storage.local.set({ token });
  try {
    const r = await fetch('http://127.0.0.1:3333/api/extensao/ping', { headers: { 'X-FindFlow-Token': token } });
    msg.textContent = r.ok ? 'Pronto! Abra um produto na Shopee e use o botão "Enviar ao FindFlow".' : 'Código salvo, mas o FindFlow não o reconheceu. Confira o código.';
  } catch {
    msg.textContent = 'Código salvo. Abra o FindFlow neste computador para conferir a ligação.';
  }
});
