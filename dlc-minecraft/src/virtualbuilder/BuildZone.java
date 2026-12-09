package virtualbuilder;

import org.bukkit.Bukkit;
import org.bukkit.Location;
import org.bukkit.Material;
import org.bukkit.World;
import org.bukkit.block.Block;
import org.bukkit.block.BlockFace;
import org.bukkit.configuration.ConfigurationSection;
import org.bukkit.configuration.file.FileConfiguration;
import org.bukkit.entity.Player;

/**
 * Zona de construcción: una caja de SIZE_X × SIZE_Y × SIZE_Z bloques en el mundo de Minecraft
 * que corresponde al tablero de la web.
 *
 * La web usa coordenadas "locales" (0..SIZE-1). La zona se orienta según hacia dónde miraba el jugador
 * al crearla, para que vea la construcción igual que en la web:
 *   x local -> hacia la derecha del jugador      y local -> hacia arriba
 *   z local -> hacia el jugador (z = 0 es el fondo, lo más lejano)
 *
 *   bloque en Minecraft = origen + derecha·x + arriba·y − adelante·z
 */
final class BuildZone {
    static final int SIZE_X = 48;
    static final int SIZE_Y = 40;
    static final int SIZE_Z = 48;
    private static final int GAP = 4; // bloques libres entre el jugador y el borde de la zona

    private final World world;
    private final int ox, oy, oz; // origen: el bloque de la esquina local (0, 0, 0)
    private final int fx, fz;     // "adelante": hacia dónde miraba el jugador (norte, sur, este u oeste)

    private BuildZone(World world, int ox, int oy, int oz, int fx, int fz) {
        this.world = world;
        this.ox = ox;
        this.oy = oy;
        this.oz = oz;
        this.fx = fx;
        this.fz = fz;
    }

    // Derecha = adelante girado 90°: mirando al sur (+z) la derecha es el oeste (−x).
    private int rx() { return -fz; }
    private int rz() { return fx; }

    /** Crea la zona frente al jugador, centrada a lo ancho, al nivel de sus pies. */
    static BuildZone inFrontOf(Player player) {
        BlockFace facing = player.getFacing(); // NORTH, SOUTH, EAST o WEST
        int fx = facing.getModX();
        int fz = facing.getModZ();
        Block feet = player.getLocation().getBlock();
        int rx = -fz, rz = fx;
        // El borde cercano (z local = SIZE_Z − 1) queda GAP bloques delante del jugador.
        int far = GAP + SIZE_Z;
        int ox = feet.getX() + fx * far - rx * (SIZE_X / 2);
        int oz = feet.getZ() + fz * far - rz * (SIZE_X / 2);
        return new BuildZone(player.getWorld(), ox, feet.getY(), oz, fx, fz);
    }

    /** Bloque de Minecraft para una celda local, o null si está fuera de la zona. */
    Block blockAt(int x, int y, int z) {
        if (x < 0 || x >= SIZE_X || y < 0 || y >= SIZE_Y || z < 0 || z >= SIZE_Z) return null;
        int wy = oy + y;
        if (wy < world.getMinHeight() || wy >= world.getMaxHeight()) return null;
        return world.getBlockAt(ox + rx() * x - fx * z, wy, oz + rz() * x - fz * z);
    }

    /** Celda local {x, y, z} de un bloque de Minecraft, o null si no está dentro de la zona. */
    int[] toLocal(Block block) {
        if (!block.getWorld().equals(world)) return null;
        int dx = block.getX() - ox, dy = block.getY() - oy, dz = block.getZ() - oz;
        int x = dx * rx() + dz * rz();  // cuánto avanza hacia la derecha
        int z = -(dx * fx + dz * fz);   // cuánto se acerca al jugador
        if (x < 0 || x >= SIZE_X || dy < 0 || dy >= SIZE_Y || z < 0 || z >= SIZE_Z) return null;
        return new int[] { x, dy, z };
    }

    /** Vacía la zona (pone aire en todo lo que no sea aire). Devuelve cuántos bloques quitó. */
    int clear() {
        int removed = 0;
        for (int x = 0; x < SIZE_X; x++) {
            for (int y = 0; y < SIZE_Y; y++) {
                for (int z = 0; z < SIZE_Z; z++) {
                    Block block = blockAt(x, y, z);
                    if (block != null && !block.getType().isAir()) {
                        block.setType(Material.AIR, false);
                        removed++;
                    }
                }
            }
        }
        return removed;
    }

    /** Dibuja (o borra) el borde de la zona en el suelo, justo debajo de su primera capa. */
    void drawBorder(Material material) {
        for (int x = 0; x < SIZE_X; x++) {
            for (int z = 0; z < SIZE_Z; z++) {
                boolean edge = x == 0 || z == 0 || x == SIZE_X - 1 || z == SIZE_Z - 1;
                if (!edge) continue;
                Block floor = blockAt(x, 0, z);
                if (floor != null) floor.getRelative(BlockFace.DOWN).setType(material, false);
            }
        }
    }

    /** Lugar para ver la zona: frente a ella, mirando hacia el centro. */
    Location viewpoint() {
        Block front = blockAt(SIZE_X / 2, 0, SIZE_Z - 1);
        // "adelante" apunta del jugador hacia la zona: el punto de vista queda unos bloques hacia atrás
        Location location = front.getLocation().add(0.5 - fx * (GAP + 2), 6, 0.5 - fz * (GAP + 2));
        location.setDirection(new org.bukkit.util.Vector(fx, -0.35, fz)); // mirar hacia la zona y un poco abajo
        return location;
    }

    /** Identificador de la zona: cambia si el jugador elige otra (la web entonces reenvía su construcción). */
    String id() {
        return world.getName() + ":" + ox + "," + oy + "," + oz + ":" + fx + "," + fz;
    }

    String describe() {
        return "mundo " + world.getName() + ", esquina (" + ox + ", " + oy + ", " + oz + "), " + SIZE_X + "x" + SIZE_Y + "x" + SIZE_Z;
    }

    // ---------- Guardar en config.yml (para que la zona siga igual al reiniciar el servidor) ----------

    void save(FileConfiguration config) {
        config.set("zona.mundo", world.getName());
        config.set("zona.x", ox);
        config.set("zona.y", oy);
        config.set("zona.z", oz);
        config.set("zona.fx", fx);
        config.set("zona.fz", fz);
    }

    static BuildZone load(FileConfiguration config) {
        ConfigurationSection section = config.getConfigurationSection("zona");
        if (section == null) return null;
        World world = Bukkit.getWorld(section.getString("mundo", ""));
        if (world == null) return null;
        return new BuildZone(world, section.getInt("x"), section.getInt("y"), section.getInt("z"),
                section.getInt("fx"), section.getInt("fz", 1));
    }
}
