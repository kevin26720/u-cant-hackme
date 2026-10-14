import { Controller, Get, Query } from '@nestjs/common';
import { AppService } from './app.service';

@Controller()
export class AppController {
  constructor(private readonly appService: AppService) {}

  @Get()
  index(): string {
    return `
<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>WebStatus Checker - Verificador de estado de sitios web</title>
  <style>
    body { font-family: Arial, sans-serif; background: #f4f6f9; margin: 0; padding: 20px; }
    .container { max-width: 700px; margin: 0 auto; background: #fff; padding: 30px; border-radius: 8px; box-shadow: 0 2px 10px rgba(0,0,0,0.1); }
    h1 { color: #2c3e50; text-align: center; }
    p { color: #34495e; text-align: center; }
    form { text-align: center; margin-top: 20px; }
    input[type="text"] { width: 70%; padding: 10px; font-size: 16px; border: 1px solid #ccc; border-radius: 4px; }
    button { padding: 10px 20px; font-size: 16px; background: #3498db; color: white; border: none; border-radius: 4px; cursor: pointer; }
    button:hover { background: #2980b9; }
  </style>
</head>
<body>
  <div class="container">
    <h1>WebStatus Checker</h1>
    <p>Comprueba el estado y contenido de cualquier URL.</p>
    <form action="/check" method="get">
      <input type="text" name="url" placeholder="https://ejemplo.com" required>
      <button type="submit">Comprobar</button>
    </form>
  </div>
</body>
</html>`;
  }

  @Get('check')
  async check(@Query('url') url: string): Promise<string> {
    if (!url) {
      return this.index();
    }
    const result = await this.appService.checkUrl(url);
    return `
<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>WebStatus Checker - Resultado</title>
  <style>
    body { font-family: Arial, sans-serif; background: #f4f6f9; margin: 0; padding: 20px; }
    .container { max-width: 700px; margin: 0 auto; background: #fff; padding: 30px; border-radius: 8px; box-shadow: 0 2px 10px rgba(0,0,0,0.1); }
    h1 { color: #2c3e50; text-align: center; }
    .result { margin-top: 20px; padding: 15px; background: #ecf0f1; border-radius: 4px; white-space: pre-wrap; word-break: break-word; }
    a { display: block; text-align: center; margin-top: 20px; color: #3498db; }
  </style>
</head>
<body>
  <div class="container">
    <h1>Resultado de la comprobación</h1>
    <div class="result">${result}</div>
    <a href="/">Volver</a>
  </div>
</body>
</html>`;
  }
}
