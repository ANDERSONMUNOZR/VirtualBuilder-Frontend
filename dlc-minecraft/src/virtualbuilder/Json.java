package virtualbuilder;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Lector de JSON muy pequeño (sin librerías), suficiente para los mensajes de la web.
 *
 * JSON se lee con la técnica de "descenso recursivo": según el primer carácter se sabe qué viene
 * ({ objeto, [ lista, " texto, número, true/false/null) y cada parte llama a las funciones de sus partes.
 *
 * Resultado en Java:  objeto -> Map,  lista -> List,  texto -> String,  número -> Double,
 *                     true/false -> Boolean,  null -> null
 */
final class Json {
    private final String text;
    private int pos;

    private Json(String text) {
        this.text = text;
    }

    /** Convierte un texto JSON en objetos de Java. Lanza IllegalArgumentException si está mal escrito. */
    static Object parse(String text) {
        Json reader = new Json(text);
        reader.skipSpaces();
        Object value = reader.value();
        reader.skipSpaces();
        if (reader.pos != text.length()) throw reader.error("sobra texto al final");
        return value;
    }

    /** Escribe un texto como JSON, con comillas y caracteres especiales escapados. */
    static String quote(String value) {
        if (value == null) return "null";
        StringBuilder out = new StringBuilder(value.length() + 2).append('"');
        for (char c : value.toCharArray()) {
            switch (c) {
                case '"' -> out.append("\\\"");
                case '\\' -> out.append("\\\\");
                case '\n' -> out.append("\\n");
                case '\r' -> out.append("\\r");
                case '\t' -> out.append("\\t");
                default -> {
                    if (c < 0x20) out.append(String.format("\\u%04x", (int) c));
                    else out.append(c);
                }
            }
        }
        return out.append('"').toString();
    }

    // ---------- Lectura ----------

    private Object value() {
        if (pos >= text.length()) throw error("el texto terminó antes de tiempo");
        char c = text.charAt(pos);
        return switch (c) {
            case '{' -> object();
            case '[' -> list();
            case '"' -> string();
            case 't' -> word("true", Boolean.TRUE);
            case 'f' -> word("false", Boolean.FALSE);
            case 'n' -> word("null", null);
            default -> number();
        };
    }

    private Map<String, Object> object() {
        Map<String, Object> map = new LinkedHashMap<>();
        pos++; // {
        skipSpaces();
        if (peek() == '}') { pos++; return map; }
        while (true) {
            skipSpaces();
            String key = string();
            skipSpaces();
            expect(':');
            skipSpaces();
            map.put(key, value());
            skipSpaces();
            if (peek() == ',') { pos++; continue; }
            expect('}');
            return map;
        }
    }

    private List<Object> list() {
        List<Object> list = new ArrayList<>();
        pos++; // [
        skipSpaces();
        if (peek() == ']') { pos++; return list; }
        while (true) {
            skipSpaces();
            list.add(value());
            skipSpaces();
            if (peek() == ',') { pos++; continue; }
            expect(']');
            return list;
        }
    }

    private String string() {
        expect('"');
        StringBuilder out = new StringBuilder();
        while (pos < text.length()) {
            char c = text.charAt(pos++);
            if (c == '"') return out.toString();
            if (c != '\\') { out.append(c); continue; }
            char escaped = text.charAt(pos++);
            switch (escaped) {
                case '"', '\\', '/' -> out.append(escaped);
                case 'b' -> out.append('\b');
                case 'f' -> out.append('\f');
                case 'n' -> out.append('\n');
                case 'r' -> out.append('\r');
                case 't' -> out.append('\t');
                case 'u' -> {
                    out.append((char) Integer.parseInt(text.substring(pos, pos + 4), 16));
                    pos += 4;
                }
                default -> throw error("escape desconocido \\" + escaped);
            }
        }
        throw error("texto sin comilla de cierre");
    }

    private Double number() {
        int start = pos;
        while (pos < text.length() && "+-0123456789.eE".indexOf(text.charAt(pos)) >= 0) pos++;
        if (start == pos) throw error("se esperaba un valor");
        return Double.valueOf(text.substring(start, pos));
    }

    private Object word(String word, Object result) {
        if (!text.startsWith(word, pos)) throw error("se esperaba " + word);
        pos += word.length();
        return result;
    }

    // ---------- Utilidades ----------

    private char peek() {
        return pos < text.length() ? text.charAt(pos) : '\0';
    }

    private void expect(char c) {
        if (peek() != c) throw error("se esperaba '" + c + "'");
        pos++;
    }

    private void skipSpaces() {
        while (pos < text.length() && Character.isWhitespace(text.charAt(pos))) pos++;
    }

    private IllegalArgumentException error(String message) {
        return new IllegalArgumentException("JSON inválido (posición " + pos + "): " + message);
    }
}
