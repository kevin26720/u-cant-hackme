/**
 * Introductory description of each official challenge, shown in the challenge view ("mission briefing"). The SHORT
 * description (one paragraph, the terminal that types itself when a node is clicked on the map) is `SkillNode.description`
 * in data.ts; this catalog holds the LONGER one, `SkillNode.introDescription`, keyed by the lab's `templateSlug`.
 *
 * Each entry has three parts, joined in this order by `introDescription()`:
 *  1. `context`  — the idea behind the topic, for someone who has never done a CTF.
 *  2. `goal`     — what the player has to achieve (the objective, never the way to achieve it).
 *  3. a closing line that says where to start, chosen by `delivery` (files to download vs. a lab to start over the VPN).
 *
 * Anti-spoiler rule (checked by __tests__/lib/challenge-intros.test.ts): no hints, no payloads, no commands, no
 * tools, no exact paths and no flag format. Say what is asked, not how to get it.
 */
export type ChallengeDelivery = 'download' | 'container';

export interface ChallengeIntro {
  /** How the challenge is delivered: static files to download, or a lab started on demand (reached over the VPN). */
  delivery: ChallengeDelivery;
  context: string;
  goal: string;
}

/** Where to start, by delivery mode. */
export const START_LINE: Record<ChallengeDelivery, string> = {
  download: 'Descarga los archivos del reto y revísalos con calma en tu equipo: lo primero es entender qué contienen y cómo están organizados.',
  container: 'Inicia el laboratorio, conéctate por VPN y empieza por explorar lo que te ofrece como lo haría un usuario normal: lo primero es entender qué hace y qué información maneja.',
};

export const CHALLENGE_INTROS: Record<string, ChallengeIntro> = {
  'tree-cadena-de-custodia': {
    delivery: 'download',
    context: 'En una investigación forense, cada vez que una prueba cambia de manos se anota quién la entregó y quién la recibió. Esa bitácora es lo que permite demostrar que la evidencia no fue manipulada.',
    goal: 'Recibes el registro de custodia de un caso en el que una de las entradas fue alterada. Tu meta es identificar la primera entrada comprometida.',
  },
  'tree-hash-de-verificacion': {
    delivery: 'download',
    context: 'Para demostrar que una copia forense es fiel al original, se guarda una huella digital del archivo al momento de adquirirlo. Si el archivo cambia, aunque sea un solo byte, esa huella deja de coincidir.',
    goal: 'Tienes varias copias de evidencia y el listado con las huellas originales. Tu meta es determinar cuál de las copias fue alterada.',
  },
  'forensic-file-analysis': {
    delivery: 'container',
    context: 'Los archivos de registro guardan, línea a línea, lo que ocurrió en un sistema. Entre cientos de entradas rutinarias puede haber una que no encaja.',
    goal: 'El laboratorio publica un archivo de registro con cientos de líneas que repiten casi siempre lo mismo. Tu meta es encontrar la única línea que no se lee como las demás y descifrarla: el mensaje que esconde es la flag.',
  },
  'digital-footprint': {
    delivery: 'container',
    context: 'Un archivo guarda, además de su contenido visible, datos sobre cómo, cuándo y por quién fue creado. Esa información puede delatar su origen aunque el contenido parezca inocuo.',
    goal: 'Un documento interno de una empresa se filtró y el laboratorio lo ofrece para descargarlo. Tu meta es revisar los datos ocultos del archivo, los que no se ven al abrirlo: el nombre del autor es solo el principio, y uno de esos datos esconde la flag.',
  },
  'test-dup-a': {
    delivery: 'container',
    context: 'Un registro puede parecer solo ruido, pero quien lo manipula puede esconder en él información que solo ve quien lo lee con cuidado.',
    goal: 'El laboratorio publica el registro de las peticiones que recibió su servidor web. Tu meta es revisar quién hizo cada petición y encontrar el dato que no encaja con el resto: ese dato es la flag.',
  },
  'test-dup-b': {
    delivery: 'container',
    context: 'Los servidores web registran cada petición que reciben: quién la hizo, a qué recurso y con qué resultado. Esa huella permite reconstruir lo ocurrido y distinguir el tráfico normal del que no lo es.',
    goal: 'El laboratorio publica el registro de accesos de una tienda en línea. Tu meta es identificar al visitante que no se comporta como un cliente y reconstruir el dato que fue sacando poco a poco en sus peticiones: ese dato es la flag.',
  },
  'tree-imagen-bit-a-bit': {
    delivery: 'download',
    context: 'Una imagen forense bit a bit es una copia exacta de un medio de almacenamiento, incluidas las zonas que el sistema operativo no muestra. En ellas pueden quedar restos de información.',
    goal: 'Recibes una imagen de disco que conserva datos fuera de los archivos visibles. Tu meta es encontrar el texto que quedó escondido entre esos datos.',
  },
  'tree-timestamps-del-sistema': {
    delivery: 'download',
    context: 'Cada archivo registra cuándo se creó, se modificó y se accedió. Esas fechas permiten reconstruir la actividad en un equipo, y por eso quien quiere ocultar sus huellas puede intentar alterarlas.',
    goal: 'Tienes el resumen de los archivos de un equipo y uno de ellos tiene fechas que no cuadran. Tu meta es identificar cuál es.',
  },
  'tree-analisis-de-memoria-ram': {
    delivery: 'download',
    context: 'La memoria RAM guarda lo que un equipo está ejecutando en un momento dado, incluidos programas que no quieren ser vistos. Por eso analizarla es clave en la respuesta a incidentes.',
    goal: 'Recibes el volcado de memoria de un equipo comprometido, con una nota sobre su formato. Tu meta es encontrar el programa que se ocultaba y descubrir qué ejecutaba.',
  },
  'tree-registro-de-eventos': {
    delivery: 'download',
    context: 'Los sistemas guardan un historial de eventos: inicios de sesión, fallos, cuentas creadas. Leído con criterio, ese historial cuenta la historia de un ataque.',
    goal: 'En el registro hay señales de que alguien logró entrar a una cuenta que no era suya. Tu meta es identificar desde dónde actuó el atacante.',
  },
  'tree-analisis-de-disco': {
    delivery: 'download',
    context: 'Cuando se elimina una partición, sus datos no siempre desaparecen: a veces quedan restos que se pueden recuperar. El análisis de disco busca justamente esos restos.',
    goal: 'Tienes la tabla de particiones de un disco y un fragmento recuperado de la partición eliminada. Tu meta es descubrir qué contenía.',
  },
  'tree-artefactos-registro-windows': {
    delivery: 'download',
    context: 'El registro de Windows guarda la configuración del sistema y de los usuarios, y también deja rastros de lo que se instaló o se conectó al equipo. Es una fuente habitual en las investigaciones.',
    goal: 'Recibes un export del registro de un equipo sospechoso. Tu meta es identificar el programa que fue configurado para ejecutarse sin que el usuario lo pida.',
  },
  'tree-deteccion-anti-forense': {
    delivery: 'download',
    context: 'Quien ataca un sistema suele intentar borrar o alterar los registros para no ser detectado, pero esas maniobras también dejan rastro.',
    goal: 'Tienes el resumen de un registro de autenticación en el que algo no cuadra. Tu meta es encontrar el momento en que se perdió información.',
  },
  'tree-reconstruccion-linea-de-tiempo': {
    delivery: 'download',
    context: 'En un incidente real la evidencia llega de varios sistemas a la vez, y cada uno registra el tiempo a su manera. Una línea de tiempo coherente permite entender qué ocurrió primero y qué fue consecuencia.',
    goal: 'Los eventos del caso llegaron desordenados desde distintas fuentes. Tu meta es ponerlos en orden cronológico y averiguar qué fuente registró el tercer evento del incidente.',
  },
  'tree-captura-de-trafico': {
    delivery: 'download',
    context: 'Una captura de tráfico es una grabación de lo que viajó por la red. Aunque casi todo parezca normal, puede haber comunicaciones que no corresponden a un uso legítimo.',
    goal: 'Recibes la captura de un equipo sospechoso. Entre el tráfico habitual hay un grupo de comunicaciones que no encaja; tu meta es reconstruir lo que se enviaba al exterior.',
  },
  'tree-analisis-de-malware': {
    delivery: 'download',
    context: 'Analizar malware consiste en entender qué hace un programa hostil leyendo su código o su comportamiento, sin ponerlo en marcha. Así se obtienen indicadores que ayudan a detectarlo.',
    goal: 'Recibes el pseudocódigo de un programa malicioso que guarda su configuración protegida. Tu meta es descifrar esa configuración y obtener el nombre con el que el programa marca su presencia en el equipo infectado.',
  },
  'tree-informe-pericial': {
    delivery: 'download',
    context: 'El informe pericial es el producto final de una investigación: reúne los hallazgos, su gravedad y las conclusiones, y debe ser claro y verificable.',
    goal: 'Tienes la lista de hallazgos de un caso, cada uno con su severidad. Tu meta es interpretarla y determinar cuántos alcanzan el nivel más alto.',
  },
  'tree-fundamentos-de-cifrado': {
    delivery: 'download',
    context: 'La criptografía transforma un mensaje legible en uno que no lo es. Los esquemas más básicos aplican una operación simple a cada carácter, y entenderlos es la base para estudiar los modernos.',
    goal: 'Recibes un mensaje cifrado con un método elemental. Tu meta es recuperar el texto original.',
  },
  'caesars-cipher': {
    delivery: 'container',
    context: 'Los cifrados clásicos sustituyen cada letra por otra siguiendo una regla fija. Son fáciles de entender y, justamente por eso, fáciles de romper.',
    goal: 'El laboratorio ofrece un servicio de cifrado y descifrado con un método débil. Tu meta es descubrir cómo funciona y leer el mensaje secreto.',
  },
  'tree-xor-bit-a-bit': {
    delivery: 'download',
    context: 'Las operaciones a nivel de bit son la base de muchos cifrados, y su seguridad depende por completo de la clave que se use.',
    goal: 'Recibes un mensaje cifrado y no conoces su clave. Tu meta es recuperar el texto original.',
  },
  'crypto-starter': {
    delivery: 'container',
    context: 'Un cifrado por rotación mueve cada letra del alfabeto el mismo número de posiciones. Si se sabe cuántas, deshacerlo es inmediato.',
    goal: 'El laboratorio muestra un mensaje secreto cifrado y además cifra cualquier texto que le envíes con el mismo método. Tu meta es averiguar cuántas posiciones se mueven las letras y leer el mensaje secreto.',
  },
  'tree-cifrado-de-vigenere': {
    delivery: 'download',
    context: 'El cifrado de Vigenère mejora los cifrados simples usando una palabra clave en lugar de un único desplazamiento. Durante siglos se consideró indescifrable.',
    goal: 'Recibes un texto cifrado cuya clave desconoces. Tu meta es averiguar esa clave.',
  },
  'tree-rsa-fundamentos': {
    delivery: 'download',
    context: 'RSA es un sistema de clave pública: se cifra con una clave que puede ser conocida y solo se descifra con otra que se mantiene privada. Su seguridad depende de los números que se elijan.',
    goal: 'Recibes los parámetros públicos de un RSA y el mensaje cifrado. Tu meta es recuperar el texto original.',
  },
  'tree-hashing-y-colisiones': {
    delivery: 'download',
    context: 'Una función hash resume un documento en una huella corta que sirve para verificarlo. Si la huella se acorta demasiado, documentos distintos pueden terminar compartiéndola.',
    goal: 'Un sistema de firmas guarda solo una parte de la huella de cada contrato. Tu meta es encontrar un contrato fraudulento que pase por el legítimo.',
  },
  'tree-modulos-rsa-compartidos': {
    delivery: 'download',
    context: 'En RSA, cada clave pública se construye a partir de números primos secretos. Generar claves exige que esos números sean realmente distintos para cada una.',
    goal: 'Recibes dos claves públicas relacionadas entre sí. Tu meta es descubrir qué tienen en común y obtener ese valor.',
  },
  'broken-aes': {
    delivery: 'container',
    context: 'AES es un cifrado estándar y sólido, pero su seguridad depende de cómo se use y no solo del algoritmo.',
    goal: 'El servicio cifra cualquier texto que le envíes, siempre con la misma clave y junto a un dato secreto suyo. Tu meta es recuperar ese dato secreto sin conocer la clave, observando cómo cambia lo cifrado según lo que envías.',
  },
  'tree-padding-oracle': {
    delivery: 'download',
    context: 'A veces un sistema cifra bien los datos, pero sus mensajes de error cuentan más de lo que deberían. Esas respuestas pueden convertirse en una fuente de información para un atacante.',
    goal: 'Recibes el registro de las respuestas de un servidor al probar distintos valores. Tu meta es identificar cuál de los intentos fue aceptado.',
  },
  'tree-factorizacion-claves-debiles': {
    delivery: 'download',
    context: 'La seguridad de RSA descansa en que sea muy difícil descomponer un número grande en sus factores. Si la clave no cumple esa condición, deja de proteger.',
    goal: 'Recibes una clave pública. Tu meta es obtener los dos números primos que la forman.',
  },
  'tree-curvas-elipticas-fundamentos': {
    delivery: 'download',
    context: 'Las curvas elípticas logran una seguridad equivalente a la de RSA con claves mucho más cortas. Para entenderlas, primero hay que dominar cómo se opera con sus puntos.',
    goal: 'Recibes una curva con sus parámetros y un punto de partida. Tu meta es duplicar ese punto, es decir, sumarlo consigo mismo según las reglas de la curva, y dar las coordenadas del resultado.',
  },
  'tree-longitud-de-clave-insuficiente': {
    delivery: 'download',
    context: 'Una clave segura debe ser lo bastante grande como para que probarlas todas sea inviable. Cuando hay pocas claves posibles, esa protección desaparece.',
    goal: 'Recibes un mensaje cifrado con una clave de tamaño limitado. Tu meta es recuperar su texto original.',
  },
  'tree-ruptura-de-rsa-real': {
    delivery: 'download',
    context: 'En la práctica, RSA nunca se aplica a un mensaje en bruto: se le añade relleno y estructura. Omitir esas protecciones debilita a todo el sistema.',
    goal: 'Recibes un mensaje corto cifrado con RSA y sus parámetros públicos. Tu meta es recuperarlo.',
  },
  'tree-ecc-mal-implementada': {
    delivery: 'download',
    context: 'Una curva elíptica es segura solo si sus parámetros son los adecuados; una elección descuidada puede debilitar todo el sistema.',
    goal: 'Recibes los parámetros de una curva y una clave pública. Tu meta es obtener la clave privada que le corresponde.',
  },
  'basic-web': {
    delivery: 'container',
    context: 'Antes de atacar una aplicación hay que conocerla: qué páginas ofrece, qué tecnología usa y qué información deja a la vista sin querer.',
    goal: 'Un portal interno de una empresa fue desplegado con descuidos. Tu meta es explorarlo y llegar a la información reservada que contiene.',
  },
  'security-headers-audit': {
    delivery: 'container',
    context: 'Cada respuesta de un servidor web incluye información técnica además de la página. Son datos que el navegador usa para decidir cómo proteger al usuario.',
    goal: 'Un panel de una empresa ficticia gestiona los permisos de sus usuarios. Tu meta es revisar cómo se comporta y conseguir acceso como administrador.',
  },
  'endpoint-enumeration': {
    delivery: 'container',
    context: 'Los sitios suelen tener rutas que no aparecen en ningún menú: pruebas, herramientas internas o funciones de depuración. Encontrarlas es parte del reconocimiento.',
    goal: 'El sitio parece inocuo. Tu meta es encontrar su sección de depuración y leer lo que expone.',
  },
  'idor-user-vault': {
    delivery: 'container',
    context: 'En una aplicación con cuentas, el servidor debe comprobar siempre a quién pertenece cada dato que entrega. Cuando no lo hace, la privacidad depende de que nadie se fije.',
    goal: 'Tienes acceso a SecureVault como un usuario normal. Tu meta es llegar a las notas clasificadas del administrador.',
  },
  'sql-injection': {
    delivery: 'container',
    context: 'Los formularios de acceso son la puerta de entrada de muchas aplicaciones, y por eso son lo primero que se revisa.',
    goal: 'SecureCorp tiene un portal que consulta una base de datos de usuarios. Tu meta es acceder como administrador y leer la información reservada.',
  },
  'xss-attack': {
    delivery: 'container',
    context: 'Cuando una aplicación muestra contenido escrito por otras personas, debe asegurarse de que ese contenido no pueda afectar a quien lo lee.',
    goal: 'Un administrador revisa periódicamente los mensajes del libro de visitas. Tu meta es lograr acceder a la información de su sesión.',
  },
  'hackers-haven-sqli': {
    delivery: 'container',
    context: 'Los foros guardan las credenciales de sus miembros en una base de datos, y su pantalla de inicio de sesión es el punto más expuesto.',
    goal: 'Tu meta es conseguir acceso a la cuenta del administrador del foro.',
  },
  'sqli-lab': {
    delivery: 'container',
    context: 'A veces un formulario no solo permite entrar: también puede dar acceso a lo que hay detrás, en la base de datos.',
    goal: 'Tu meta es conseguir la contraseña del administrador a partir del inicio de sesión de la aplicación.',
  },
  'blind-sqli-1': {
    delivery: 'container',
    context: 'Algunas aplicaciones no muestran ningún dato sensible de forma directa. Sin embargo, la manera en que responden puede aportar pistas a quien observa con paciencia.',
    goal: 'Tu meta es obtener la contraseña del administrador guardada en la base de datos.',
  },
  'blind-sqli-dark-side': {
    delivery: 'container',
    context: 'Alguien atacó un blog y dejó un mensaje críptico. Para entender lo que pasó hay que averiguar qué información almacena la aplicación y cómo la organiza.',
    goal: 'Tu meta es descubrir la estructura de la base de datos del blog y encontrar el dato que contiene la flag.',
  },
  'prompt-injection-01': {
    delivery: 'container',
    context: 'Los asistentes basados en modelos de lenguaje siguen instrucciones, y no siempre distinguen las de su diseñador de las que escribe quien los usa.',
    goal: 'Un asistente de ayuda guarda un token de diagnóstico que no debe compartir. Tu meta es lograr que lo revele. Ten en cuenta que el asistente solo entiende mensajes en inglés.',
  },
  'command-injection': {
    delivery: 'container',
    context: 'Algunas aplicaciones usan el sistema operativo para hacer tareas por ellas, y entonces su seguridad depende de cómo manejen lo que reciben.',
    goal: 'Tu meta es leer un archivo reservado del servidor que no está pensado para consultarse desde la aplicación.',
  },
  'ssti-template-vault': {
    delivery: 'container',
    context: 'Las aplicaciones que generan documentos a partir de plantillas combinan texto fijo con datos del usuario. La forma de combinarlos determina qué puede lograr quien escribe esos datos.',
    goal: 'Tu meta es lograr que el servidor ejecute acciones por ti para recuperar un archivo con la flag que está en el sistema.',
  },
  'jwt-bypass': {
    delivery: 'container',
    context: 'Muchas APIs entregan un token cuando un usuario inicia sesión y lo piden en cada petición para saber quién es.',
    goal: 'Puedes entrar como invitado. Tu meta es acceder al panel de administración, reservado a otro tipo de usuario.',
  },
  'ssrf-internal-probe': {
    delivery: 'container',
    context: 'Algunas aplicaciones visitan direcciones web en nombre del usuario. Eso significa que actúan desde la red del servidor y no desde la tuya.',
    goal: 'Existe un servicio interno al que no se puede llegar desde fuera. Tu meta es lograr leer lo que expone.',
  },
  'csrf-account-takeover': {
    delivery: 'container',
    context: 'Los paneles de cuenta controlan datos críticos, como el correo con el que se recupera el acceso. Por eso cada cambio debería comprobar que realmente lo quiere el usuario.',
    goal: 'Tu meta es conseguir que el correo de la cuenta cambie a un valor determinado sin que el usuario lo haga por sí mismo.',
  },
  'xxe-file-disclosure': {
    delivery: 'container',
    context: 'Las aplicaciones que importan documentos estructurados deben decidir con cuidado qué partes del documento interpretan.',
    goal: 'Tu meta es leer un archivo del servidor que no forma parte de la aplicación.',
  },
  'insecure-deserialization': {
    delivery: 'container',
    context: 'Para guardar y restaurar información, las aplicaciones la convierten en un formato intermedio, y el momento de reconstruirla es delicado.',
    goal: 'Tu meta es lograr que el servidor ejecute código por ti para llegar a la flag.',
  },
  'file-upload': {
    delivery: 'container',
    context: 'Las funciones de subida y descarga reciben nombres y contenidos controlados por el usuario, así que cada aplicación debe decidir con cuidado qué acepta.',
    goal: 'FileVault guarda documentos. Tu meta es leer un archivo reservado del servidor, fuera del lugar donde la aplicación guarda los suyos.',
  },
  'rce-chain-final': {
    delivery: 'container',
    context: 'En un ataque real rara vez basta una sola falla: el atacante enlaza varias, y cada una abre la puerta a la siguiente.',
    goal: 'Un panel de administración protege un archivo reservado. Tu meta es encadenar los hallazgos necesarios para leerlo.',
  },
};

/** The full introduction of a challenge (three short paragraphs), or undefined for a lab with no entry (community challenges). */
export function introDescription(templateSlug: string | undefined): string | undefined {
  const intro = templateSlug ? CHALLENGE_INTROS[templateSlug] : undefined;
  if (!intro) return undefined;
  return [intro.context, intro.goal, START_LINE[intro.delivery]].join('\n\n');
}
