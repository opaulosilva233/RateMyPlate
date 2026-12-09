const status = document.querySelector('#status');

try {
  const response = await fetch('/api/v1/health', { signal: AbortSignal.timeout(5000) });
  if (!response.ok) throw new Error('Servidor indisponível.');

  status.textContent = 'Servidor e base de dados disponíveis.';
} catch {
  status.textContent = 'O servidor ou a base de dados está indisponível.';
}
