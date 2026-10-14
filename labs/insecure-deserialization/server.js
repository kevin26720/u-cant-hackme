const express = require('express');
const nodeSerialize = require('node-serialize');

const app = express();
app.use(express.json());

const HTML = `<!DOCTYPE html>
<html lang="es">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>PerfilManager - Restauración de Perfiles</title>
    <style>
        body { font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; background: #f4f6f9; margin: 0; padding: 2rem; color: #2c3e50; }
        .container { max-width: 720px; margin: auto; background: #ffffff; padding: 2rem; border-radius: 12px; box-shadow: 0 4px 20px rgba(0,0,0,0.08); }
        h1 { color: #1f3a5f; margin-top: 0; }
        label { display: block; margin: 1rem 0 0.3rem; font-weight: 600; }
        input, textarea { width: 100%; padding: 0.7rem; border: 1px solid #ccd5e0; border-radius: 6px; font-size: 1rem; box-sizing: border-box; }
        textarea { font-family: 'Courier New', monospace; min-height: 120px; }
        button { margin-top: 1rem; background: #1f3a5f; color: white; border: none; padding: 0.7rem 1.4rem; border-radius: 6px; cursor: pointer; font-size: 1rem; }
        button:hover { background: #2c5282; }
        pre { background: #f0f4fa; padding: 1rem; border-radius: 6px; overflow-x: auto; font-size: 0.9rem; }
        .note { background: #fff9e6; border-left: 4px solid #e6c200; padding: 0.8rem; border-radius: 4px; margin-top: 1.5rem; }
    </style>
</head>
<body>
    <div class="container">
        <h1>PerfilManager</h1>
        <p>Herramienta interna de recursos humanos para guardar y restaurar perfiles de empleados.</p>
        <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 1rem;">
            <div>
                <label for="name">Nombre</label>
                <input id="name" type="text" placeholder="Ej. Ana Torres">
            </div>
            <div>
                <label for="email">Correo corporativo</label>
                <input id="email" type="email" placeholder="ana.torres@empresa.local">
            </div>
        </div>
        <button onclick="guardarPerfil()">Guardar perfil</button>
        <label for="serialized">Perfil serializado</label>
        <textarea id="serialized" placeholder='{"name":"Ana Torres","email":"ana.torres@empresa.local"}'></textarea>
        <button onclick="restaurarPerfil()">Restaurar perfil</button>
        <label for="resultado">Resultado</label>
        <pre id="resultado">Sin restaurar.</pre>
        <div class="note">
            <strong>Nota:</strong> Este es un entorno de laboratorio controlado. La deserialización de datos no confiables es extremadamente peligrosa y nunca debe realizarse en producción.
        </div>
    </div>
    <script>
        async function guardarPerfil() {
            const name = document.getElementById('name').value;
            const email = document.getElementById('email').value;
            const resp = await fetch('/save', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ name, email })
            });
            const data = await resp.text();
            document.getElementById('serialized').value = data;
        }
        async function restaurarPerfil() {
            const profile = document.getElementById('serialized').value;
            const resp = await fetch('/restore', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ profile })
            });
            const data = await resp.json();
            document.getElementById('resultado').textContent = JSON.stringify(data, null, 2);
        }
    </script>
</body>
</html>`;

app.get('/', (req, res) => {
    res.type('text/html').send(HTML);
});

app.post('/save', (req, res) => {
    const { name, email } = req.body;
    if (typeof name !== 'string' || typeof email !== 'string') {
        return res.status(400).json({ error: 'Datos inválidos: se requieren nombre y correo.' });
    }
    const serialized = nodeSerialize.serialize({ name, email });
    res.type('text/plain').send(serialized);
});

app.post('/restore', (req, res) => {
    const { profile } = req.body;
    if (typeof profile !== 'string') {
        return res.status(400).json({ error: 'Se requiere una cadena serializada.' });
    }

    // VULNERABLE: deserialización de datos no confiables (CWE-502).
    // node-serialize usa eval() para reconstruir funciones; jamás debe usarse
    // con datos proporcionados por el usuario.
    const restored = nodeSerialize.unserialize(profile);

    res.json({ restored });
});

const PORT = 80;
app.listen(PORT, '0.0.0.0', () => {
    console.log(`PerfilManager escuchando en el puerto ${PORT}`);
});
