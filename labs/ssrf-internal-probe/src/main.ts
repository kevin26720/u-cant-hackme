import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import * as http from 'http';
import * as fs from 'fs';

async function bootstrap() {
  // Servicio interno simulado en 127.0.0.1:3001
  const internalServer = http.createServer((req, res) => {
    if (req.method === 'GET') {
      try {
        const flag = fs.readFileSync('/flag.txt', 'utf8').trim();
        res.writeHead(200, { 'Content-Type': 'text/plain' });
        res.end(flag);
      } catch (err) {
        res.writeHead(500);
        res.end('Error interno');
      }
    } else {
      res.writeHead(405);
      res.end('Method Not Allowed');
    }
  });
  internalServer.listen(3001, '127.0.0.1', () => {
    console.log('Servicio interno escuchando en 127.0.0.1:3001');
  });

  // Aplicación Nest en puerto 80
  const app = await NestFactory.create(AppModule);
  app.enableCors();
  await app.listen(80, '0.0.0.0');
  console.log('Aplicación escuchando en puerto 80');
}
bootstrap();
