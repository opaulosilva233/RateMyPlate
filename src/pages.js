import { readFileSync } from 'node:fs';

function readTemplate(name) {
  return readFileSync(new URL('./views/' + name + '.html', import.meta.url), 'utf8');
}

export function registerPages(app) {
  const pages = [
    ['/', 'explore', 'Explorar'],
    ['/entrar', 'login', 'Entrar'],
    ['/criar-conta', 'register', 'Criar conta'],
    ['/comunidade', 'community', 'Comunidade'],
    ['/administracao', 'admin', 'Administração'],
    ['/perfil', 'profile', 'Perfil'],
    ['/restaurantes/:id', 'restaurant', 'Restaurante'],
    ['/avaliacoes', 'reviews', 'Avaliações'],
    ['/guardados', 'saved', 'Guardados'],
  ];

  for (const [path, page, title] of pages) {
    app.get(path, (_request, response) => {
      response.type('html').send(readTemplate('layout')
        .replace('{{title}}', title)
        .replace('{{page}}', page)
        .replace('{{content}}', () => readTemplate(page)));
    });
  }
}
