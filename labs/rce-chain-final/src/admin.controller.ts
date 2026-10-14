import { Controller, Get, Post, Body, UseGuards } from '@nestjs/common';
import { AdminAuthGuard } from './auth.guard';
import { exec } from 'child_process';

@Controller('admin')
@UseGuards(AdminAuthGuard)
export class AdminController {
  @Get()
  getPanel() {
    return `
      <!DOCTYPE html>
      <html>
        <head>
          <title>NovaOps Admin</title>
          <style>
            body { font-family: Arial, sans-serif; margin: 2rem; }
            h1 { color: #2c3e50; }
            pre { background: #f4f4f4; padding: 1rem; border-radius: 4px; }
            input { padding: 0.4rem; width: 300px; }
            button { padding: 0.4rem 1rem; }
          </style>
        </head>
        <body>
          <h1>Panel de Administración NovaOps</h1>
          <form id="diagForm">
            <label>Host a diagnosticar:</label>
            <input name="host" value="localhost" />
            <button type="submit">Ejecutar ping</button>
          </form>
          <pre id="output"></pre>
          <script>
            document.getElementById('diagForm').addEventListener('submit', async (e) => {
              e.preventDefault();
              const host = new FormData(e.target).get('host');
              const res = await fetch('/admin/diagnostico', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                credentials: 'include',
                body: JSON.stringify({ host })
              });
              const data = await res.json();
              document.getElementById('output').textContent = data.output || data.error || JSON.stringify(data);
            });
          </script>
        </body>
      </html>
    `;
  }

  @Post('diagnostico')
  runDiagnostic(@Body() body: { host?: string }) {
    const host = body?.host || 'localhost';

    // Vulnerabilidad CWE-78: la entrada del usuario se concatena directamente
    // en un comando que se ejecuta con exec() (shell habilitado)
    const command = `ping -c 2 ${host}`;

    return new Promise((resolve) => {
      exec(command, { timeout: 5000 }, (error, stdout, stderr) => {
        if (error) {
          resolve({ ok: false, output: stderr || error.message });
        } else {
          resolve({ ok: true, output: stdout });
        }
      });
    });
  }
}
