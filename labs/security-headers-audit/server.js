const express = require('express');
const fs = require('fs');
const app = express();
const PORT = 80;

app.use(express.urlencoded({ extended: false }));
app.use(express.json());

// Página principal
app.get('/', (req, res) => {
  res.send(`
    <!DOCTYPE html>
    <html lang="es">
    <head>
      <meta charset="UTF-8">
      <meta name="viewport" content="width=device-width, initial-scale=1.0">
      <title>TechNova Solutions - Panel Interno</title>
      <style>
        body { font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; background: #f4f7f9; margin: 0; padding: 2rem; color: #333; }
        .container { max-width: 600px; margin: 0 auto; background: #fff; padding: 2rem; border-radius: 8px; box-shadow: 0 2px 4px rgba(0,0,0,0.1); }
        h1 { color: #2c3e50; }
        button { background: #3498db; color: white; border: none; padding: 10px 20px; border-radius: 4px; cursor: pointer; font-size: 1rem; }
        button:hover { background: #2980b9; }
        a { color: #3498db; }
      </style>
    </head>
    <body>
      <div class="container">
        <h1>TechNova Solutions</h1>
        <p>Panel de gestión interna. Acceso restringido.</p>
        <form action="/login" method="POST">
          <button type="submit">Iniciar sesión como invitado</button>
        </form>
      </div>
    </body>
    </html>
  `);
});

// Login: establece cookie insegura (sin HttpOnly, Secure ni SameSite)
app.post('/login', (req, res) => {
  // Vulnerable: cookie de rol sin protección
  res.setHeader('Set-Cookie', 'role=guest; Path=/');
  res.redirect('/dashboard');
});

// Dashboard
app.get('/dashboard', (req, res) => {
  const role = getRole(req);
  if (role === 'admin') {
    return res.redirect('/admin');
  }
  res.send(`
    <!DOCTYPE html>
    <html lang="es">
    <head><meta charset="UTF-8"><title>Dashboard Invitado</title>
    <style>
      body { font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; background: #f4f7f9; margin: 0; padding: 2rem; color: #333; }
      .container { max-width: 600px; margin: 0 auto; background: #fff; padding: 2rem; border-radius: 8px; box-shadow: 0 2px 4px rgba(0,0,0,0.1); }
      h1 { color: #2c3e50; }
      a { color: #3498db; }
    </style>
    </head>
    <body>
      <div class="container">
        <h1>Panel de Invitado</h1>
        <p>Bienvenido, invitado. Solo los administradores pueden acceder a la información confidencial.</p>
        <p><a href="/admin">Ir a zona admin</a> (restringido)</p>
      </div>
    </body>
    </html>
  `);
});

// Ruta de administración: muestra la flag si el rol es admin
app.get('/admin', (req, res) => {
  const role = getRole(req);
  if (role !== 'admin') {
    res.status(403).send('Acceso denegado: se requiere rol admin.');
    return;
  }
  try {
    const flag = fs.readFileSync('/flag.txt', 'utf8').trim();
    res.send(`
      <!DOCTYPE html>
      <html lang="es">
      <head><meta charset="UTF-8"><title>Panel Admin</title>
      <style>
        body { font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; background: #f4f7f9; margin: 0; padding: 2rem; color: #333; }
        .container { max-width: 600px; margin: 0 auto; background: #fff; padding: 2rem; border-radius: 8px; box-shadow: 0 2px 4px rgba(0,0,0,0.1); }
        h1 { color: #2c3e50; }
      </style>
      </head>
      <body>
        <div class="container">
          <h1>Panel de Administración</h1>
          <p>Flag: ${flag}</p>
        </div>
      </body>
      </html>
    `);
  } catch (err) {
    res.status(500).send('Error al leer la flag');
  }
});

// Función auxiliar para extraer el rol de la cookie
function getRole(req) {
  if (!req.headers.cookie) return null;
  const cookies = req.headers.cookie.split(';').reduce((acc, c) => {
    const [k, v] = c.trim().split('=');
    acc[k] = v;
    return acc;
  }, {});
  return cookies.role;
}

app.listen(PORT, '0.0.0.0', () => {
  console.log(`Servidor escuchando en puerto ${PORT}`);
});
