/* Lista GTK da 10.000 righe, per misurare la fluidita' dello scorrimento.
 * In console: "STATO pronto" al primo frame, poi ogni secondo
 *   STATO fps_gtk=N scostamento=PIXEL tick=M
 * fps_gtk = frame in cui GTK ha davvero disegnato (segnale "paint" del frame clock);
 * tick = giri del frame clock. Il tick callback tiene acceso il clock, quindi a lista ferma
 * tick resta alto mentre fps_gtk scende a 0. */
#include <gtk/gtk.h>
#include <stdio.h>

#define N_ROWS 10000

typedef struct {
  GtkWidget *window;
  GtkAdjustment *vadj;
  int paints, ticks;
  gint64 since;
  gboolean ready;
} App;

static const char *words[] = {
  "lorem", "ipsum", "dolor", "sit", "amet", "consectetur", "adipiscing", "elit",
  "sed", "eiusmod", "tempor", "incididunt", "labore", "magna", "aliqua", "veniam",
};

static const char *icons[] = {
  "folder-symbolic", "document-open-symbolic", "edit-find-symbolic", "user-trash-symbolic",
  "emblem-system-symbolic", "list-add-symbolic",
};

static void
setup_cb (GtkListItemFactory *factory, GtkListItem *item, gpointer data)
{
  GtkWidget *row = gtk_box_new (GTK_ORIENTATION_HORIZONTAL, 12);
  GtkWidget *text = gtk_box_new (GTK_ORIENTATION_VERTICAL, 2);
  GtkWidget *title = gtk_label_new (NULL);
  GtkWidget *subtitle = gtk_label_new (NULL);

  gtk_label_set_xalign (GTK_LABEL (title), 0);
  gtk_label_set_xalign (GTK_LABEL (subtitle), 0);
  gtk_widget_add_css_class (subtitle, "caption");
  gtk_widget_add_css_class (subtitle, "dim-label");
  gtk_box_append (GTK_BOX (row), gtk_image_new ());
  gtk_box_append (GTK_BOX (text), title);
  gtk_box_append (GTK_BOX (text), subtitle);
  gtk_box_append (GTK_BOX (row), text);
  gtk_list_item_set_child (item, row);
}

static void
bind_cb (GtkListItemFactory *factory, GtkListItem *item, gpointer data)
{
  GtkWidget *icon = gtk_widget_get_first_child (gtk_list_item_get_child (item));
  GtkWidget *title = gtk_widget_get_first_child (gtk_widget_get_next_sibling (icon));
  guint i = gtk_list_item_get_position (item);
  guint n = G_N_ELEMENTS (words);
  char *text = g_strdup_printf ("Riga %04u — %s %s %s %s", i + 1, words[i % n],
                                words[(i / 3 + 5) % n], words[(i / 7 + 9) % n], words[(i * 5 + 2) % n]);
  char *detail = g_strdup_printf ("%s %s, elemento %u di %d", words[(i * 3 + 1) % n],
                                  words[(i / 2 + 7) % n], i + 1, N_ROWS);

  gtk_image_set_from_icon_name (GTK_IMAGE (icon), icons[i % G_N_ELEMENTS (icons)]);
  gtk_label_set_label (GTK_LABEL (title), text);
  gtk_label_set_label (GTK_LABEL (gtk_widget_get_next_sibling (title)), detail);
  g_free (text);
  g_free (detail);
}

static void
paint_cb (GdkFrameClock *clock, App *app)
{
  app->paints++;
  if (!app->ready)
    {
      app->ready = TRUE;
      printf ("STATO finestra=%dx%d\n", gtk_widget_get_width (app->window),
              gtk_widget_get_height (app->window));
      printf ("STATO pronto\n");
    }
}

static gboolean
tick_cb (GtkWidget *widget, GdkFrameClock *clock, gpointer data)
{
  App *app = data;
  gint64 now = g_get_monotonic_time ();

  app->ticks++;
  if (app->since == 0)
    app->since = now;
  if (now - app->since >= G_USEC_PER_SEC)
    {
      double s = (now - app->since) / (double) G_USEC_PER_SEC;
      printf ("STATO fps_gtk=%.1f scostamento=%.0f tick=%.1f\n", app->paints / s,
              gtk_adjustment_get_value (app->vadj), app->ticks / s);
      app->paints = app->ticks = 0;
      app->since = now;
    }
  return G_SOURCE_CONTINUE;
}

static void
realize_cb (GtkWidget *window, App *app)
{
  g_signal_connect (gtk_widget_get_frame_clock (window), "paint", G_CALLBACK (paint_cb), app);
}

static void
activate_cb (GtkApplication *gtk_app, App *app)
{
  const char **strings = g_new0 (const char *, N_ROWS + 1);
  GtkListItemFactory *factory = gtk_signal_list_item_factory_new ();
  GtkWidget *scrolled = gtk_scrolled_window_new ();
  GtkWidget *list;

  for (int i = 0; i < N_ROWS; i++)
    strings[i] = "";
  g_signal_connect (factory, "setup", G_CALLBACK (setup_cb), NULL);
  g_signal_connect (factory, "bind", G_CALLBACK (bind_cb), NULL);
  list = gtk_list_view_new (GTK_SELECTION_MODEL (gtk_single_selection_new (
                              G_LIST_MODEL (gtk_string_list_new (strings)))), factory);
  g_free (strings);
  gtk_scrolled_window_set_child (GTK_SCROLLED_WINDOW (scrolled), list);
  app->vadj = gtk_scrolled_window_get_vadjustment (GTK_SCROLLED_WINDOW (scrolled));

  app->window = gtk_application_window_new (gtk_app);
  gtk_window_set_title (GTK_WINDOW (app->window), "Lista di prova");
  gtk_window_maximize (GTK_WINDOW (app->window));
  gtk_window_set_child (GTK_WINDOW (app->window), scrolled);
  g_signal_connect (app->window, "realize", G_CALLBACK (realize_cb), app);
  gtk_widget_add_tick_callback (app->window, tick_cb, app, NULL);
  gtk_window_present (GTK_WINDOW (app->window));
}

int
main (int argc, char **argv)
{
  static App app;
  GtkApplication *gtk_app = gtk_application_new ("org.example.ListaProva", G_APPLICATION_NON_UNIQUE);

  setvbuf (stdout, NULL, _IOLBF, 0);
  g_signal_connect (gtk_app, "activate", G_CALLBACK (activate_cb), &app);
  return g_application_run (G_APPLICATION (gtk_app), argc, argv);
}
