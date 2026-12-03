import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import java.io.IOException;
import java.net.InetSocketAddress;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Map;

public class Main {
    private static final Path ROOT = Path.of("").toAbsolutePath();
    private static final Path PUBLIC = ROOT.resolve("public");
    private static final Path CATALOG = ROOT.resolve("docs/data/catalog.json");
    private static final Map<String, String> TYPES = Map.of(".html", "text/html; charset=utf-8", ".css", "text/css; charset=utf-8", ".js", "text/javascript; charset=utf-8", ".ttf", "font/ttf");

    public static void main(String[] args) throws IOException {
        HttpServer server = HttpServer.create(new InetSocketAddress(8080), 0);
        server.createContext("/api/catalog", Main::catalog);
        server.createContext("/", Main::staticFile);
        server.start();
        System.out.println("Kretsverket kör på http://localhost:8080");
    }

    private static void catalog(HttpExchange exchange) throws IOException {
        if (!exchange.getRequestMethod().equals("GET")) { send(exchange, 405, "text/plain; charset=utf-8", "Endast GET stöds.".getBytes()); return; }
        try { send(exchange, 200, "application/json; charset=utf-8", Files.readAllBytes(CATALOG)); }
        catch (IOException error) { send(exchange, 503, "application/json; charset=utf-8", "{\"error\":\"Katalogen är inte tillgänglig.\"}".getBytes()); }
    }

    private static void staticFile(HttpExchange exchange) throws IOException {
        if (!exchange.getRequestMethod().equals("GET")) { send(exchange, 405, "text/plain; charset=utf-8", "Endast GET stöds.".getBytes()); return; }
        String request = exchange.getRequestURI().getPath();
        String relative = request.equals("/") ? "index.html" : request.substring(1);
        Path file = PUBLIC.resolve(relative).normalize();
        if (!file.startsWith(PUBLIC) || !Files.isRegularFile(file)) { send(exchange, 404, "text/plain; charset=utf-8", "Sidan finns inte.".getBytes()); return; }
        String name = file.getFileName().toString();
        String extension = name.contains(".") ? name.substring(name.lastIndexOf('.')) : "";
        send(exchange, 200, TYPES.getOrDefault(extension, "application/octet-stream"), Files.readAllBytes(file));
    }

    private static void send(HttpExchange exchange, int status, String type, byte[] body) throws IOException {
        exchange.getResponseHeaders().set("Content-Type", type);
        exchange.getResponseHeaders().set("Cache-Control", "no-store");
        exchange.sendResponseHeaders(status, body.length);
        exchange.getResponseBody().write(body);
        exchange.close();
    }
}
