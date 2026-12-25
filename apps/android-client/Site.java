package app.alexb.lobby;

import java.net.URI;
import java.util.Locale;

/** HTTP and HTTPS origins are valid sites. Never accept a path or credentials as part of the site. */
final class Site {
    static final String DEFAULT = "http://43.143.74.162:8989";

    static String settingValue(String current) {
        return current == null ? DEFAULT : current;
    }

    static String socket(String origin) { return (origin.startsWith("https:") ? "wss://" : "ws://") + URI.create(origin).getRawAuthority() + "/room-wire"; }

    static boolean web(String s) { return "https".equalsIgnoreCase(s) || "http".equalsIgnoreCase(s); }

    static String parse(String value) {
        if (value == null) return null;
        try {
            URI u = URI.create(value.trim());
            if (!web(u.getScheme()) || u.getHost() == null ||
                u.getRawUserInfo() != null || u.getRawQuery() != null || u.getRawFragment() != null ||
                u.getRawAuthority().endsWith(":") || u.getPort() == 0 || u.getPort() > 65535 ||
                !("".equals(u.getRawPath()) || "/".equals(u.getRawPath()))) return null;
            return origin(u);
        } catch (IllegalArgumentException e) {
            return null;
        }
    }

    private static String origin(URI u) {
        int port = u.getPort();
        String scheme = u.getScheme().toLowerCase(Locale.ROOT);
        return scheme + "://" + u.getHost().toLowerCase(Locale.ROOT) +
                ((port < 0 || port == (scheme.equals("https") ? 443 : 80)) ? "" : ":" + port);
    }

    static boolean same(String site, String url) {
        if (url == null) return false;
        try {
            URI u = URI.create(url);
            return web(u.getScheme()) && u.getHost() != null
                    && u.getRawUserInfo() == null && site.equals(origin(u));
        } catch (IllegalArgumentException e) {
            return false;
        }
    }

    static String fileName(String site, String url) {
        if ((site + "/downloads/AlexB.apk").equals(url)) return "AlexB.apk";
        if ((site + "/downloads/AlexB.exe").equals(url)) return "AlexB.exe";
        return null;
    }
}

