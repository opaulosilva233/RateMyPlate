import { once } from 'node:events';
import { createServer } from 'node:http';
import { createApp } from './app.js';
import { readConfig } from './config.js';
import { connectDatabase, disconnectDatabase } from './database.js';

async function start() {
  const config = readConfig();
  if (config.databaseUri) {
    try {
      await connectDatabase(config.databaseUri);
    } catch (error) {
      if (!config.allowNoDatabase) {
        throw new Error(`Não foi possível preparar o MongoDB (${error.code ?? error.name}).`);
      }
      console.warn(`MongoDB indisponível; a iniciar sem base de dados (${error.code ?? error.name}).`);
    }
  } else {
    console.warn('A iniciar sem MongoDB; apenas funcionalidades sem persistência estarão disponíveis.');
  }

  const server = createServer(createApp(config));
  server.listen(config.port, config.host);
  await once(server, 'listening');
  console.log(`RateMyPlate disponível em http://${config.host}:${config.port}`);

  function stop() {
    process.off('SIGINT', stop);
    process.off('SIGTERM', stop);
    server.close(async () => {
      try {
        await disconnectDatabase();
      } catch (error) {
        console.error('Erro ao desligar o MongoDB:', error.name);
        process.exitCode = 1;
      }
    });
  }

  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}

try {
  await start();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
  await disconnectDatabase();
}
