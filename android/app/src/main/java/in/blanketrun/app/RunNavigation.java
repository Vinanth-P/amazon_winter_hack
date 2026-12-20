package in.blanketrun.app;

/** Projects GPS fixes onto the route already selected in Blanket Run.
 * Off the route we suppress all turn hints until the rider checks the map. */
final class RunNavigation {
    private final double[] lat, lng, metres;
    private final int[] turns;
    private final String[] labels;
    private final boolean hi;
    private final double minutes;
    private String lastCue = "";
    double remaining, fraction;
    int eta;
    boolean onRoute;

    RunNavigation(double[] lat, double[] lng, double minutes, int[] turns,
                  String[] labels, boolean hi) {
        this.lat = lat;
        this.lng = lng;
        this.minutes = minutes;
        this.turns = turns;
        this.labels = labels;
        this.hi = hi;
        metres = new double[lat.length];
        for (int i = 1; i < lat.length; i++) {
            double dx = (lng[i] - lng[i - 1]) * 111320 * Math.cos(Math.toRadians(lat[i]));
            metres[i] = metres[i - 1] + Math.hypot(dx, (lat[i] - lat[i - 1]) * 110540);
        }
    }

    String update(double y, double x) {
        double dx = 111320 * Math.cos(Math.toRadians(y)), best = Double.POSITIVE_INFINITY, at = 0;
        for (int i = 1; i < lat.length; i++) {
            double ax = (lng[i-1] - x) * dx, ay = (lat[i-1] - y) * 110540;
            double vx = (lng[i] - lng[i-1]) * dx, vy = (lat[i] - lat[i-1]) * 110540;
            double lengthSquared = vx * vx + vy * vy;
            if (lengthSquared <= 0) continue;
            double t = Math.max(0, Math.min(1, -(ax * vx + ay * vy) / lengthSquared));
            double distance = Math.hypot(ax + t * vx, ay + t * vy);
            if (distance >= best) continue;
            best = distance;
            at = metres[i-1] + (metres[i] - metres[i-1]) * t;
        }
        onRoute = best <= 80;
        if (!onRoute) return once("off", hi ? "मार्ग से बाहर हैं। नक्शा देखें।" : "Off route. Check the map.");
        double total = metres[lat.length - 1];
        remaining = total - at;
        fraction = at / total;
        eta = (int) Math.ceil(minutes * (1 - fraction));
        for (int i = 0; i < turns.length; i++) {
            int offset = turns[i];
            if (offset < 0 || offset >= metres.length || labels[i] == null) continue;
            double d = metres[offset] - at;
            if (d < -4) continue;
            if (d > 180) return null;
            int m = (int) Math.round(d / 10) * 10;
            String lead = d < 12 ? (hi ? "अब" : "Now") :
                (hi ? m + " मीटर बाद" : "In " + m + " metres");
            return once(i + (d > 35 ? "-soon" : "-near"), lead + ", " + labels[i]);
        }
        return null;
    }

    private String once(String id, String text) {
        if (lastCue.equals(id)) return null;
        lastCue = id;
        return text;
    }
}
