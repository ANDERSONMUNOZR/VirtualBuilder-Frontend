package virtualbuilder;

import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.Base64;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.logging.Level;
import java.util.logging.Logger;

/**
 * Servidor WebSocket mínimo escrito a mano (protocolo RFC 6455), sin librerías.
 *
 * Cómo funciona un WebSocket:
 *  1. "Apretón de manos": el navegador manda una petición HTTP con la cabecera Sec-WebSocket-Key.
 *     El servidor responde "101 Switching Protocols" con Sec-WebSocket-Accept = Base64(SHA-1(clave + GUID fijo)).
 *     Desde ese momento la conexión deja de ser HTTP y queda abierta en los dos sentidos.
 *  2. "Tramas" (frames): cada mensaje viaja en tramas con una cabecera pequeña:
 *     - byte 1: FIN (¿última parte?) + opcode (1 = texto, 8 = cerrar, 9 = ping, 10 = pong)
 *     - byte 2: MASK (el navegador siempre enmascara) + largo (o 126 / 127 si el largo va en 2 u 8 bytes más)
 *     - 4 bytes de máscara (solo del navegador al servidor) y luego los datos.
 *
 * Seguridad: solo escucha en 127.0.0.1 (esta PC) y solo acepta páginas servidas desde localhost.
 */
final class MiniWebSocketServer {

    /** Lo que el plugin hace cuando pasa algo en la conexión. Se llama desde hilos de red (no del juego). */
    interface Listener {
        void onOpen(Client client);
        void onMessage(Client client, String text);
        void onClose(Client client);
    }

    private static final String GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"; // fijo por el estándar
    private static final int MAX_MESSAGE = 16 * 1024 * 1024; // 16 MB

    private final int port;
    private final Listener listener;
    private final Logger log;
    private final Set<Client> clients = ConcurrentHashMap.newKeySet();
    private ServerSocket server;
    private volatile boolean running;

    MiniWebSocketServer(int port, Listener listener, Logger log) {
        this.port = port;
        this.listener = listener;
        this.log = log;
    }

    void start() throws IOException {
        server = new ServerSocket(port, 50, InetAddress.getLoopbackAddress()); // solo esta PC
        running = true;
        Thread acceptor = new Thread(this::acceptLoop, "VirtualBuilder-WebSocket");
        acceptor.setDaemon(true);
        acceptor.start();
    }

    void stop() {
        running = false;
        try { if (server != null) server.close(); } catch (IOException ignored) { }
        for (Client client : clients) client.close();
        clients.clear();
    }

    int clientCount() {
        return clients.size();
    }

    /** Envía un texto a todas las páginas conectadas. */
    void broadcast(String text) {
        for (Client client : clients) client.send(text);
    }

    private void acceptLoop() {
        while (running) {
            try {
                Socket socket = server.accept();
                Thread thread = new Thread(() -> handle(socket), "VirtualBuilder-cliente");
                thread.setDaemon(true);
                thread.start();
            } catch (IOException e) {
                if (running) log.log(Level.WARNING, "Error aceptando conexion", e);
            }
        }
    }

    // ---------- 1. Apretón de manos (HTTP) ----------

    private void handle(Socket socket) {
        Client client = null;
        try (socket) {
            socket.setTcpNoDelay(true);
            InputStream in = new BufferedInputStream(socket.getInputStream());
            OutputStream out = socket.getOutputStream();

            Map<String, String> headers = readHttpHeaders(in);
            String key = headers.get("sec-websocket-key");
            if (key == null) {
                writeHttp(out, "400 Bad Request", "Este puerto es solo para el WebSocket de VirtualBuilder.");
                return;
            }
            if (!originAllowed(headers.get("origin"))) {
                log.warning("Conexion rechazada desde " + headers.get("origin") + " (solo se aceptan paginas de localhost)");
                writeHttp(out, "403 Forbidden", "Origen no permitido");
                return;
            }
            String accept = Base64.getEncoder().encodeToString(sha1(key.trim() + GUID));
            out.write(("HTTP/1.1 101 Switching Protocols\r\n"
                    + "Upgrade: websocket\r\n"
                    + "Connection: Upgrade\r\n"
                    + "Sec-WebSocket-Accept: " + accept + "\r\n\r\n").getBytes(StandardCharsets.ISO_8859_1));
            out.flush();

            client = new Client(socket, out);
            clients.add(client);
            listener.onOpen(client);
            readFrames(in, client);
        } catch (IOException e) {
            // La página se cerró o se recargó: es normal, no es un error.
        } catch (RuntimeException e) {
            log.log(Level.WARNING, "Error en la conexion WebSocket", e);
        } finally {
            if (client != null) {
                clients.remove(client);
                listener.onClose(client);
            }
        }
    }

    /** Lee la petición HTTP hasta la línea vacía y devuelve sus cabeceras (en minúsculas). */
    private static Map<String, String> readHttpHeaders(InputStream in) throws IOException {
        StringBuilder request = new StringBuilder();
        int b;
        while ((b = in.read()) != -1) {
            request.append((char) b);
            if (request.length() > 16_384) throw new IOException("Cabeceras demasiado largas");
            if (request.length() >= 4 && request.substring(request.length() - 4).equals("\r\n\r\n")) break;
        }
        Map<String, String> headers = new HashMap<>();
        String[] lines = request.toString().split("\r\n");
        for (int i = 1; i < lines.length; i++) { // la línea 0 es "GET / HTTP/1.1"
            int colon = lines[i].indexOf(':');
            if (colon > 0) headers.put(lines[i].substring(0, colon).trim().toLowerCase(Locale.ROOT), lines[i].substring(colon + 1).trim());
        }
        return headers;
    }

    /** Solo páginas servidas desde esta PC (así ninguna página de internet puede construir en tu mundo). */
    private static boolean originAllowed(String origin) {
        if (origin == null) return true; // programas locales (no navegadores)
        return origin.startsWith("http://localhost:") || origin.equals("http://localhost")
                || origin.startsWith("http://127.0.0.1:") || origin.equals("http://127.0.0.1");
    }

    private static void writeHttp(OutputStream out, String status, String body) throws IOException {
        byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
        out.write(("HTTP/1.1 " + status + "\r\nContent-Type: text/plain; charset=utf-8\r\nContent-Length: " + bytes.length
                + "\r\nConnection: close\r\n\r\n").getBytes(StandardCharsets.ISO_8859_1));
        out.write(bytes);
        out.flush();
    }

    private static byte[] sha1(String text) {
        try {
            return MessageDigest.getInstance("SHA-1").digest(text.getBytes(StandardCharsets.ISO_8859_1));
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }

    // ---------- 2. Tramas (frames) ----------

    private void readFrames(InputStream in, Client client) throws IOException {
        ByteArrayOutputStream message = new ByteArrayOutputStream();
        while (running) {
            int b0 = in.read();
            if (b0 == -1) return; // la página cerró la conexión
            int b1 = readByte(in);
            boolean fin = (b0 & 0x80) != 0;
            int opcode = b0 & 0x0F;
            boolean masked = (b1 & 0x80) != 0;
            long length = b1 & 0x7F;
            if (length == 126) length = (readByte(in) << 8) | readByte(in);
            else if (length == 127) {
                length = 0;
                for (int i = 0; i < 8; i++) length = (length << 8) | readByte(in);
            }
            if (length > MAX_MESSAGE || message.size() + length > MAX_MESSAGE) throw new IOException("Mensaje demasiado grande");
            byte[] mask = masked ? readBytes(in, 4) : null;
            byte[] payload = readBytes(in, (int) length);
            if (mask != null) {
                for (int i = 0; i < payload.length; i++) payload[i] ^= mask[i % 4]; // quitar la máscara
            }

            switch (opcode) {
                case 0x0, 0x1 -> { // continuación o texto
                    message.write(payload);
                    if (fin) {
                        listener.onMessage(client, message.toString(StandardCharsets.UTF_8));
                        message.reset();
                    }
                }
                case 0x8 -> { // cerrar
                    client.sendFrame(0x8, payload);
                    return;
                }
                case 0x9 -> client.sendFrame(0xA, payload); // ping -> pong
                default -> { /* pong o binario: se ignora */ }
            }
        }
    }

    private static int readByte(InputStream in) throws IOException {
        int b = in.read();
        if (b == -1) throw new IOException("Conexión cerrada");
        return b;
    }

    private static byte[] readBytes(InputStream in, int count) throws IOException {
        byte[] data = in.readNBytes(count);
        if (data.length != count) throw new IOException("Conexión cerrada");
        return data;
    }

    /** Una página conectada. */
    static final class Client {
        private final Socket socket;
        private final OutputStream out;
        volatile String name = "web";

        Client(Socket socket, OutputStream out) {
            this.socket = socket;
            this.out = out;
        }

        void send(String text) {
            sendFrame(0x1, text.getBytes(StandardCharsets.UTF_8));
        }

        /** Escribe una trama. El servidor NO enmascara (solo el navegador lo hace). */
        synchronized void sendFrame(int opcode, byte[] payload) {
            try {
                out.write(0x80 | opcode); // FIN + opcode
                if (payload.length < 126) {
                    out.write(payload.length);
                } else if (payload.length < 65_536) {
                    out.write(126);
                    out.write(payload.length >>> 8);
                    out.write(payload.length & 0xFF);
                } else {
                    out.write(127);
                    for (int i = 7; i >= 0; i--) out.write((int) (((long) payload.length >>> (8 * i)) & 0xFF));
                }
                out.write(payload);
                out.flush();
            } catch (IOException e) {
                close();
            }
        }

        void close() {
            try { socket.close(); } catch (IOException ignored) { }
        }
    }
}
