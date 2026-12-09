package virtualbuilder;

import org.bukkit.Bukkit;
import org.bukkit.ChatColor;
import org.bukkit.Material;
import org.bukkit.block.Block;
import org.bukkit.command.Command;
import org.bukkit.command.CommandSender;
import org.bukkit.entity.Player;
import org.bukkit.event.EventHandler;
import org.bukkit.event.EventPriority;
import org.bukkit.event.Listener;
import org.bukkit.event.block.BlockBreakEvent;
import org.bukkit.event.block.BlockPlaceEvent;
import org.bukkit.event.player.PlayerJoinEvent;
import org.bukkit.event.player.PlayerQuitEvent;
import org.bukkit.plugin.java.JavaPlugin;

import java.io.IOException;
import java.util.List;
import java.util.Map;

/**
 * DLC de VirtualBuilder: conecta la página web con Minecraft.
 *
 *   Web  ──WebSocket (ws://localhost:8765)──►  este plugin  ──►  pone o quita bloques en la zona
 *   Web  ◄──────────────────────────────────  este plugin  ◄──  un jugador pone o rompe un bloque en la zona
 *
 * Mensajes (texto JSON):
 *   web -> Minecraft:  {"type":"hello","client":"constructor"}
 *                      {"type":"set","blocks":[[x,y,z,"minecraft:stone"], [x,y,z,null], ...]}   (null = quitar)
 *                      {"type":"replace","blocks":[...]}   (vacía la zona y luego pone los bloques)
 *                      {"type":"clear"}
 *   Minecraft -> web:  {"type":"status","zone":true,"zoneId":"...","size":[48,40,48],"players":1,"pages":1}
 *                      {"type":"block","x":3,"y":0,"z":5,"block":"minecraft:stone","player":"Steve"}
 *                      {"type":"done","action":"set","count":12,"skipped":0}
 *                      {"type":"error","message":"..."}
 *
 * Importante: Minecraft solo deja tocar el mundo desde su hilo principal. Los mensajes llegan por hilos
 * de red, así que se pasan al hilo del juego con Bukkit.getScheduler().runTask(...).
 */
public final class VirtualBuilderPlugin extends JavaPlugin implements Listener {
    private static final int PORT = 8765;

    private MiniWebSocketServer sockets;
    private BuildZone zone;

    // Nota: los mensajes de la consola van sin tildes porque la ventana de Windows (cmd) no las muestra bien.

    @Override
    public void onEnable() {
        zone = BuildZone.load(getConfig());
        getServer().getPluginManager().registerEvents(this, this);
        sockets = new MiniWebSocketServer(PORT, new MiniWebSocketServer.Listener() {
            @Override public void onOpen(MiniWebSocketServer.Client client) {
                runOnGameThread(() -> client.send(statusJson()));
            }
            @Override public void onMessage(MiniWebSocketServer.Client client, String text) {
                Object parsed;
                try {
                    parsed = Json.parse(text);
                } catch (IllegalArgumentException e) {
                    client.send(errorJson(e.getMessage()));
                    return;
                }
                runOnGameThread(() -> handleMessage(client, parsed));
            }
            @Override public void onClose(MiniWebSocketServer.Client client) {
                runOnGameThread(() -> {
                    getLogger().info("Se desconecto la pagina: " + client.name);
                    broadcastStatus();
                });
            }
        }, getLogger());
        try {
            sockets.start();
            getLogger().info("Esperando a la web en ws://localhost:" + PORT
                    + (zone == null ? " (falta elegir la zona: usa /vb zona)" : " - zona: " + zone.describe()));
        } catch (IOException e) {
            getLogger().severe("No se pudo abrir el puerto " + PORT + " (hay otro servidor abierto?): " + e.getMessage());
        }
    }

    @Override
    public void onDisable() {
        if (sockets != null) sockets.stop();
    }

    private void runOnGameThread(Runnable task) {
        if (isEnabled()) Bukkit.getScheduler().runTask(this, task);
    }

    // ---------- Mensajes de la web ----------

    private void handleMessage(MiniWebSocketServer.Client client, Object parsed) {
        if (!(parsed instanceof Map<?, ?> message)) {
            client.send(errorJson("Se esperaba un objeto JSON"));
            return;
        }
        String type = String.valueOf(message.get("type"));
        switch (type) {
            case "hello" -> {
                client.name = String.valueOf(message.get("client"));
                getLogger().info("Se conecto la pagina: " + client.name);
                tellPlayers(ChatColor.AQUA + "La web (" + client.name + ") se conectó a VirtualBuilder.");
                broadcastStatus();
            }
            case "set" -> applyBlocks(client, message.get("blocks"), false);
            case "replace" -> applyBlocks(client, message.get("blocks"), true);
            case "clear" -> {
                if (!requireZone(client)) return;
                int removed = zone.clear();
                client.send("{\"type\":\"done\",\"action\":\"clear\",\"count\":" + removed + ",\"skipped\":0}");
            }
            default -> client.send(errorJson("Tipo de mensaje desconocido: " + type));
        }
    }

    /** Pone los bloques que manda la web: [[x, y, z, "minecraft:stone"], ...]; null = quitar. */
    private void applyBlocks(MiniWebSocketServer.Client client, Object list, boolean replace) {
        if (!requireZone(client)) return;
        if (!(list instanceof List<?> blocks)) {
            client.send(errorJson("Falta la lista de bloques"));
            return;
        }
        if (replace) zone.clear();
        int count = 0, skipped = 0;
        for (Object item : blocks) {
            if (!(item instanceof List<?> cell) || cell.size() < 4
                    || !(cell.get(0) instanceof Number x) || !(cell.get(1) instanceof Number y) || !(cell.get(2) instanceof Number z)) {
                skipped++;
                continue;
            }
            Material material = cell.get(3) == null ? Material.AIR : Material.matchMaterial(String.valueOf(cell.get(3)));
            Block block = zone.blockAt(x.intValue(), y.intValue(), z.intValue());
            if (material == null || !material.isBlock() || block == null) {
                skipped++;
                continue;
            }
            block.setType(material, false); // false: sin física (la arena no se cae, el agua no corre)
            count++;
        }
        if (replace) tellPlayers(ChatColor.AQUA + "La web (" + client.name + ") construyó " + count + " bloques.");
        client.send("{\"type\":\"done\",\"action\":\"" + (replace ? "replace" : "set") + "\",\"count\":" + count
                + ",\"skipped\":" + skipped + "}");
    }

    private boolean requireZone(MiniWebSocketServer.Client client) {
        if (zone != null) return true;
        client.send(errorJson("Primero elige dónde construir: en Minecraft escribe /vb zona"));
        return false;
    }

    // ---------- Eventos del juego: lo que el jugador hace en la zona se avisa a la web ----------

    @EventHandler(priority = EventPriority.MONITOR, ignoreCancelled = true)
    public void onPlace(BlockPlaceEvent event) {
        Block block = event.getBlockPlaced();
        int[] cell = zone == null ? null : zone.toLocal(block);
        if (cell == null) return;
        String player = event.getPlayer().getName();
        // Se lee un instante después, cuando el bloque ya quedó puesto.
        Bukkit.getScheduler().runTask(this, () -> sendBlock(cell, block.getType(), player));
    }

    @EventHandler(priority = EventPriority.MONITOR, ignoreCancelled = true)
    public void onBreak(BlockBreakEvent event) {
        int[] cell = zone == null ? null : zone.toLocal(event.getBlock());
        if (cell == null) return;
        sendBlock(cell, Material.AIR, event.getPlayer().getName());
    }

    @EventHandler
    public void onJoin(PlayerJoinEvent event) {
        broadcastStatus();
        Player player = event.getPlayer();
        Bukkit.getScheduler().runTaskLater(this, () -> player.sendMessage(ChatColor.AQUA + "VirtualBuilder: "
                + (zone == null ? "usa /vb zona para elegir dónde aparecerán las construcciones de la web."
                                : "usa /vb ir para ver la zona de construcción.")), 40);
    }

    @EventHandler
    public void onQuit(PlayerQuitEvent event) {
        Bukkit.getScheduler().runTask(this, this::broadcastStatus); // un instante después ya no cuenta
    }

    private void sendBlock(int[] cell, Material material, String player) {
        String block = material.isAir() ? "null" : Json.quote(material.getKey().toString());
        sockets.broadcast("{\"type\":\"block\",\"x\":" + cell[0] + ",\"y\":" + cell[1] + ",\"z\":" + cell[2]
                + ",\"block\":" + block + ",\"player\":" + Json.quote(player) + "}");
    }

    // ---------- Comando /vb ----------

    @Override
    public boolean onCommand(CommandSender sender, Command command, String label, String[] args) {
        String action = args.length == 0 ? "estado" : args[0].toLowerCase();
        switch (action) {
            case "zona" -> {
                if (!(sender instanceof Player player)) {
                    sender.sendMessage("Este comando lo debe usar un jugador dentro del juego.");
                    return true;
                }
                if (zone != null) zone.drawBorder(Material.GRASS_BLOCK); // borra el borde de la zona anterior
                zone = BuildZone.inFrontOf(player);
                zone.drawBorder(Material.WHITE_CONCRETE);
                zone.save(getConfig());
                saveConfig();
                player.sendMessage(ChatColor.GREEN + "Zona de construcción lista frente a ti (borde blanco en el suelo, "
                        + BuildZone.SIZE_X + "×" + BuildZone.SIZE_Z + " bloques). Lo que hagas en la web aparecerá aquí.");
                broadcastStatus();
            }
            case "limpiar" -> {
                if (zone == null) { sender.sendMessage(ChatColor.RED + "Aún no hay zona. Usa /vb zona."); return true; }
                int removed = zone.clear();
                sender.sendMessage(ChatColor.YELLOW + "Zona vacía: se quitaron " + removed + " bloques.");
            }
            case "ir" -> {
                if (!(sender instanceof Player player)) return true;
                if (zone == null) { sender.sendMessage(ChatColor.RED + "Aún no hay zona. Usa /vb zona."); return true; }
                player.teleport(zone.viewpoint());
            }
            case "estado" -> {
                sender.sendMessage(ChatColor.AQUA + "VirtualBuilder · páginas conectadas: " + sockets.clientCount());
                sender.sendMessage(ChatColor.AQUA + "Zona: " + (zone == null ? "sin elegir (usa /vb zona)" : zone.describe()));
            }
            default -> sender.sendMessage(ChatColor.GRAY + "Uso: /vb zona | limpiar | ir | estado");
        }
        return true;
    }

    // ---------- Utilidades ----------

    private String statusJson() {
        return "{\"type\":\"status\",\"zone\":" + (zone != null) + ",\"zoneId\":" + (zone == null ? "null" : Json.quote(zone.id()))
                + ",\"size\":[" + BuildZone.SIZE_X + "," + BuildZone.SIZE_Y + ","
                + BuildZone.SIZE_Z + "],\"players\":" + Bukkit.getOnlinePlayers().size() + ",\"pages\":" + sockets.clientCount() + "}";
    }

    private void broadcastStatus() {
        if (sockets != null) sockets.broadcast(statusJson());
    }

    private static String errorJson(String message) {
        return "{\"type\":\"error\",\"message\":" + Json.quote(message) + "}";
    }

    private static void tellPlayers(String message) {
        for (Player player : Bukkit.getOnlinePlayers()) player.sendMessage(message);
    }
}
