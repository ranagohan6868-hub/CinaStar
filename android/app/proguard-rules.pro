# CinaStar Android ProGuard Rules
-keepattributes *Annotation*
-keepclassmembers class studio.cinastar.app.MainActivity {
    public *;
}
-dontwarn android.webkit.**
