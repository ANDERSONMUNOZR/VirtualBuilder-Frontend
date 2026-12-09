# DLC Minecraft — VirtualBuilder

Conecta la página web con **Minecraft Java 1.20.1**: lo que construyes en la web aparece en Minecraft,
y en el modo bloques también funciona al revés (lo que pones o rompes en Minecraft aparece en la web).

```
Página web ──WebSocket (ws://localhost:8765)──► plugin VirtualBuilder (servidor Paper 1.20.1) ──► bloques en el mundo
Página web ◄──────────────────────────────────── plugin ◄── un jugador pone o rompe un bloque en la zona
```

## Encender todo (3 pasos)

1. **Servidor:** doble clic en `servidor-minecraft/iniciar.bat` (carpeta `Builder MC`). Espera el mensaje `Done`.
2. **Minecraft:** abre el launcher con la versión **1.20.1** → Multijugador → Conexión directa → `localhost`.
   La primera vez, dentro del juego escribe **`/vb zona`**: se marca con un borde blanco el lugar donde
   aparecerán las construcciones (frente a ti). `/vb ir` te lleva a verla.
3. **Web:** `python servidor.py` en `VirtualBuilder-Frontend` y abre:
   - `http://localhost:8080/constructor.html` → botón **Minecraft** (punto verde = conectado). Sincroniza en vivo.
   - `http://localhost:8080/taller.html` → botón **Minecraft** y luego **Enviar**: las figuras se convierten en bloques.

**Atajo:** `Builder MC/iniciar_todo.bat` hace los pasos 1 y 3 con un doble clic (enciende lo que falte y abre Chrome).

Punto del botón: gris = apagado · amarillo = buscando el servidor · naranja = falta `/vb zona` · verde = listo.

## Comandos dentro de Minecraft

| Comando | Qué hace |
|---|---|
| `/vb zona` | Elige la zona de construcción (48×40×48 bloques) frente a ti |
| `/vb ir` | Te lleva a un punto desde donde se ve la zona |
| `/vb limpiar` | Vacía la zona |
| `/vb estado` | Muestra cuántas páginas están conectadas |

## Archivos

| Archivo | Para qué sirve |
|---|---|
| `src/virtualbuilder/VirtualBuilderPlugin.java` | Plugin: recibe mensajes de la web, pone bloques, avisa lo que hacen los jugadores |
| `src/virtualbuilder/MiniWebSocketServer.java` | Servidor WebSocket escrito a mano (apretón de manos HTTP + tramas) |
| `src/virtualbuilder/BuildZone.java` | La zona: convierte coordenadas de la web en bloques de Minecraft y al revés |
| `src/virtualbuilder/Json.java` | Lector de JSON pequeño (sin librerías) |
| `src/plugin.yml` | Nombre, versión y comandos del plugin |
| `compilar.bat` | Compila con `javac` y copia el `.jar` a `servidor-minecraft/plugins` |
| `../js/minecraft/minecraftLink.js` | Conexión de la web (WebSocket con reconexión) y botón de estado |
| `../js/minecraft/constructorSync.js` | Sincronización en vivo del modo bloques |
| `../js/minecraft/voxelize.js` | Convierte figuras (cubo, esfera, cono…) en bloques |
| `../js/minecraft/palette.js` | Colores de la web → concreto de Minecraft |

## Ideas clave para la defensa

- **WebSocket:** conexión que queda abierta en los dos sentidos (HTTP solo responde cuando le preguntas).
- **Hilos:** los mensajes llegan por hilos de red, pero Minecraft solo deja tocar el mundo desde su hilo principal:
  por eso el plugin usa `Bukkit.getScheduler().runTask(...)`.
- **Sin eco infinito:** cada cambio de la web lleva un `source`; lo que vino de Minecraft (`source: 'minecraft'`)
  no se reenvía, y Minecraft solo avisa de lo que hacen los jugadores.
- **Voxelizar:** cada cubito cuyo centro cae dentro de la figura se vuelve un bloque. Para figuras giradas,
  el punto se lleva al espacio propio de la figura con la matriz inversa y ahí se usa su fórmula
  (por ejemplo, cilindro: x² + z² ≤ r²).
- **Seguridad:** el plugin solo escucha en `127.0.0.1` y solo acepta páginas de `localhost`.

## Si algo falla

- Botón en amarillo todo el rato → el servidor no está encendido o el plugin no cargó (en la ventana del servidor
  debe decir `Esperando a la web en ws://localhost:8765`).
- "Primero elige dónde construir" → falta `/vb zona` dentro del juego.
- Después de cambiar el código Java: `compilar.bat` y reiniciar el servidor (`stop` y otra vez `iniciar.bat`).
