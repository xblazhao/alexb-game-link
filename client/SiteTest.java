package app.alexb.lobby;

/** Run on a host JDK without any device or network. */
public class SiteTest {
    public static void main(String[] args) {
        String base = "https://play.example";
        assert Site.socket("https://play.example:8443").equals("wss://play.example:8443/room-wire");
        assert base.equals(Site.parse(" HTTPS://Play.EXAMPLE:443/ "));
        assert "https://[::1]:8443".equals(Site.parse("https://[::1]:8443/"));
        for (String invalid : new String[]{null, "", "1234", "http://play.example",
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
