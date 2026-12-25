package app.alexb.lobby;

/** Run on a host JDK without any device or network. */
public class SiteTest {
    public static void main(String[] args) {
        assert Site.DEFAULT.equals(Site.parse(Site.DEFAULT));
        assert Site.DEFAULT.equals(Site.settingValue(null));
        assert "http://custom.example:8888".equals(Site.settingValue("http://custom.example:8888"));
        assert "http://custom.example:8888".equals(Site.parse("http://custom.example:8888"));
        assert "http://play.example".equals(Site.parse(" HTTP://Play.Example:80/ "));
        assert Site.socket("http://host:443").equals("ws://host:443/room-wire");
        assert Site.same("http://host","http://host:80/join");
        assert !Site.same("https://host","http://host/");
        assert !Site.same("http://host","https://host/");
        String base = "https://play.example";
        assert Site.socket("https://play.example:8443").equals("wss://play.example:8443/room-wire");
        assert base.equals(Site.parse(" HTTPS://Play.EXAMPLE:443/ "));
        assert "https://[::1]:8443".equals(Site.parse("https://[::1]:8443/"));
        for (String invalid : new String[]{null, "", "1234", "ftp://play.example", "http://user@host", "http://host:0",
             "https://host:", "https://user@host", "https://host#xx", "https://host/?r=x",
             "https://host:0", "https://host:65536", "https://host/../", "https://host/%2F"}) {
            assert Site.parse(invalid) == null : invalid;
        }
        assert Site.same(base, base + "/join/123/456?game=test");
        assert !Site.same(base, base + ".other/path");
        assert !Site.same(base, base + ":8443/path");
        assert !Site.same(base, "https://user@play.example/path");
        assert "AlexB.apk".equals(Site.fileName(base, base + "/downloads/AlexB.apk"));
        assert Site.fileName(base, "https://other/downloads/AlexB.apk") == null;
        assert Site.fileName(base, base + "/downloads/../file") == null;
        System.out.println("Android site rules passed");
    }
}
