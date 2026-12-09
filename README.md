# VirtualBuilder — laboratorio educativo de construcción

> Construye tus ideas con las manos.

Aplicación web para armar objetos 3D con **figuras geométricas** (y con bloques), usando el mouse o **gestos de las
manos** reconocidos con **MediaPipe**. Cada figura muestra sus medidas y su volumen con la fórmula, hay **retos
guiados** y un **modo juego** donde lo que armaste se convierte en un jefe. Incluye una expansión (**DLC**) que lleva
las construcciones a un mundo de **Minecraft Java Edition** en tiempo real.

Proyecto integrador — Lenguaje de Programación Frontend · Tecnología Superior en Desarrollo de Software ·
Instituto Superior Tecnológico Liceo Cristiano · 2026.

## Integrantes
| Integrante | Responsabilidades |
|---|---|
| Michael George España Vera | HTML5, Bootstrap, estructura de páginas y navegación |
| Jaime Eduardo Gaybor Gómez | CSS3, estilos responsive, diseño visual y biblioteca de bloques |
| Anderson Javier Muñoz Rivera | JavaScript, constructor 3D, MediaPipe, guardado y pruebas |

## Tecnologías
- **HTML5, CSS3, Bootstrap 5 y JavaScript puro** (módulos ES, sin frameworks).
- **Three.js 0.160** (gráficos 3D) desde CDN.
- **MediaPipe Tasks Vision** (Hand Landmarker): 21 puntos por mano; el modelo está en `models/`.
- **localStorage** para guardar y abrir creaciones.
- DLC: plugin en **Java 17** para un servidor **Paper 1.20.1**, conectado a la web con un **WebSocket** escrito a mano.

## Funcionalidades del formulario
| # | Funcionalidad | Dónde está |
|---|---|---|
| 1 | Biblioteca de figuras / bloques y materiales | Panel izquierdo del Taller (8 figuras, 10 colores) y del modo Bloques (con buscador) |
| 2 | Colocar con el mouse | Elegir figura y clic en el tablero o en la cara de otra figura (se alinea como en Minecraft) |
| 3 | Editar, reemplazar, eliminar y deshacer | Medidas, giro, color, duplicar, borrar, pintar; `Ctrl + Z` / `Ctrl + Y` |
| 4 | Guardar y recuperar con localStorage | Botones **Guardar** (`Ctrl + S`) y **Mis creaciones** del panel derecho |
| 5 | Retos guiados con progreso | Camión, casa y cohete: cada pieza encaja sola en su molde; barra de progreso |
| 6 | Gestos con MediaPipe | Botón **Gestos** del Taller: elegir, agarrar, mover, profundidad, estirar, girar el tablero, borrar |

**Extras**
- Medidas y volumen de cada figura con su fórmula (por ejemplo `V = π · r² · h`).
- Modo juego "Construye y destruye": al completar un reto, el objeto es un **jefe** con ataques propios
  (el camión embiste, la casa salta y el cohete dispara y se lanza contra la nave). Se juega con la mano, el teclado o el mouse.
- **DLC Minecraft**: en el modo Bloques, cada bloque aparece al instante en Minecraft y al revés; en el Taller,
  el botón **Enviar** convierte las figuras en bloques.

## Cómo ejecutarlo
La cámara del navegador solo funciona en `localhost` o en `https`, por eso se usa un servidor local con Python:

```bash
python servidor.py
```
Luego abrir <http://localhost:8080> en **Chrome**. (`servidor.py` evita que el navegador mezcle archivos viejos
guardados en caché y solo acepta conexiones de la misma computadora.)

**DLC Minecraft:** necesita Minecraft Java 1.20.1 y un servidor Paper 1.20.1 con el plugin. Los pasos están en
[`dlc-minecraft/README.md`](dlc-minecraft/README.md).

## Controles
**Taller (mouse y teclado)**
| Acción | Control |
|---|---|
| Colocar figura | Elegirla a la izquierda y clic en el tablero o en otra figura (`Esc` para terminar) |
| Mover / subir y bajar | Arrastrar / rueda o `Shift` mientras arrastras (también `RePág` / `AvPág`) |
| Girar la vista / zoom | Arrastrar el espacio vacío / rueda |
| Duplicar / borrar | `Ctrl + D` / `Supr` |
| Imán a la cuadrícula / pegar a caras | `G` / `H` |
| Pantalla amplia | `F` |

**Modo Bloques:** clic izquierdo usa la herramienta, clic derecho borra; `B` colocar · `E` borrar · `P` pintar ·
`I` copiar material.

**Gestos:** ver la página [Guía de gestos](gestos.html).

## Estructura
```
index.html              Portada con escena 3D
taller.html             Taller de figuras (página principal de trabajo)
constructor.html        Modo Bloques (base del DLC)
gestos.html             Guía de gestos
servidor.py             Servidor local (sin caché)
css/                    Tema, pantalla de carga, portada, editor, taller, gestos y páginas informativas
models/                 Modelo de MediaPipe para detectar manos
js/loader.js            Pantalla de carga
js/home/                Portada (escena 3D y animaciones)
js/taller/              Taller: figuras y fórmulas, modelo de datos, historial, escena, mouse, gestos, retos,
                        juego y jefes
js/constructor/         Modo Bloques: mundo, historial, escena 3D, herramientas e interfaz
js/gestures/            MediaPipe: cámara, análisis de gestos (pinza, puño, filtro de temblor) y dibujo de las manos
js/storage/             Guardar y abrir creaciones (localStorage)
js/minecraft/           Conexión con Minecraft, sincronización y conversión de figuras a bloques
dlc-minecraft/          Plugin de Minecraft en Java (WebSocket, zona de construcción, comandos /vb)
```

## Cómo está organizado el código
Cada página tiene un **modelo de datos** (`Workshop` en el Taller, `World` en el modo Bloques) que avisa con un
evento `change` cada vez que algo cambia. De ese único aviso dependen el dibujo 3D, el historial de deshacer, las
estadísticas y la sincronización con Minecraft. Por eso el mouse, los gestos y Minecraft pueden modificar la misma
creación sin conocerse entre ellos.
