const express = require('express');
const session = require('express-session');
const fs = require('fs');
const path = require('path');

const app = express();

// Configuración de sesión (cookie SameSite=Lax para permitir CSRF vía GET de navegación)
app.use(session({
  secret: 'secreto-super-seguro-para-ctf',
  resave: false,
  saveUninitialized: false,
  cookie: {
    httpOnly: true,
    sameSite: 'lax',   // Lax permite cookies en navegación top-level GET
    secure: false      // HTTP, no HTTPS
  }
}));

// Middleware para asegurar que siempre hay una sesión de víctima iniciada
app.use((req, res, next) => {
  if (!req.session.user) {
    req.session.user = { email: 'victima@example.com' };
  }
  next();
});

// Parseo de body para POST (formularios)
app.use(express.urlencoded({ extended: false }));

// Página principal redirige al panel
app.get('/', (req, res) => {
  res.redirect('/account');
});

// Panel de cuenta
app.get('/account', (req, res) => {
  const email = req.session.user.email;
  res.send(`
    <!DOCTYPE html>
    <html lang="es">
    <head>
      <meta charset="UTF-8">
      <meta name="viewport" content="width=device-width, initial-scale=1.0">
      <title>Panel de Cuenta - MiBanco</title>
      <style>
        body { font-family: Arial, sans-serif; background-color: #f4f4f4; margin: 0; padding: 20px; }
        .container { max-width: 600px; margin: auto; background: white; padding: 30px; border-radius: 8px; box-shadow: 0 0 10px rgba(0,0,0,0.1); }
        h1 { color: #2c3e50; }
        .info { margin: 20px 0; padding: 10px; background: #ecf0f1; border-radius: 5px; }
        label { display: block; margin-bottom: 5px; font-weight: bold; }
        input[type="email"] { width: 100%; padding: 10px; margin-bottom: 15px; border: 1px solid #bdc3c7; border-radius: 4px; }
        button { background-color: #3498db; color: white; padding: 10px 20px; border: none; border-radius: 5px; cursor: pointer; }
        button:hover { background-color: #2980b9; }
        .logout { margin-top: 20px; display: block; text-align: right; }
        .objetivo { margin: 0 0 20px; padding: 12px 15px; background: #fff8e1; border-left: 4px solid #f39c12; border-radius: 4px; color: #5d4300; }
      </style>
    </head>
    <body>
      <div class="container">
        <h1>Panel de Cuenta - MiBanco</h1>
        <p class="objetivo" role="note">
          <strong>Objetivo del laboratorio:</strong> consigue que la cuenta de la víctima cambie su correo a
          flag@ctf.local mediante una petición lanzada desde otra página.
        </p>
        <div class="info">
          <strong>Usuario:</strong> victima<br>
          <strong>Email actual:</strong> ${email}
        </div>
        <h2>Cambiar Email</h2>
        <form action="/change-email" method="POST">
          <label for="email">Nuevo email:</label>
          <input type="email" id="email" name="email" required>
          <button type="submit">Actualizar</button>
        </form>
        <a class="logout" href="/logout">Cerrar sesión</a>
      </div>
    </body>
    </html>
  `);
});

// Endpoint vulnerable a CSRF: acepta GET y POST sin token anti-CSRF
app.all('/change-email', (req, res) => {
  const newEmail = req.body.email || req.query.email;
  if (!newEmail) {
    return res.redirect('/account?error=no_email');
  }

  // Si el email es el valor crítico, revelar la flag
  if (newEmail === 'flag@ctf.local') {
    fs.readFile('/flag.txt', 'utf8', (err, data) => {
      if (err) {
        return res.status(500).send('Error al leer la flag');
      }
      res.type('text/plain').send(`¡Felicidades! Flag: ${data}`);
    });
  } else {
    // Actualizar email en sesión
    req.session.user.email = newEmail;
    res.redirect('/account?success=1');
  }
});

// Cerrar sesión (destruye la sesión, pero al volver se creará una nueva)
app.get('/logout', (req, res) => {
  req.session.destroy(() => {
    res.redirect('/account');
  });
});

const PORT = 80;
app.listen(PORT, '0.0.0.0', () => {
  console.log(`Servidor escuchando en puerto ${PORT}`);
});
