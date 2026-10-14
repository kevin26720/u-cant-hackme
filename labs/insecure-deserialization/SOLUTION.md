# Solución: Deserialización Insegura (node-serialize / CVE-2017-5941)

## Descripción general
El servicio **PerfilManager** permite guardar y restaurar perfiles de empleados mediante un formato serializado. Internamente usa la librería `node-serialize`, conocida por su vulnerabilidad de deserialización insegura (CWE-502, CVE-2017-5941). Al deserializar datos no confiables, es posible inyectar una función que se ejecuta en el servidor, logrando ejecución remota de código (RCE).

## Objetivo
Leer el archivo `/flag.txt` y obtener la bandera.

## Pasos para explotar

### 1. Reconocimiento
Accede a la aplicación web (`http://<ip-del-reto>/`). Observa que hay dos operaciones:
- **Guardar perfil** → serializa un objeto JSON con `name` y `email`.
- **Restaurar perfil** → recibe una cadena serializada y la deserializa.

Prueba una operación legítima:
