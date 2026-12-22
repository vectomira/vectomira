/* Finestra GTK minima: un bottone che conta e un campo copiato in un'etichetta.
 * Ogni cambiamento finisce anche in console ("STATO ..."), per i test. */
#include <gtk/gtk.h>
#include <malloc.h>
#include <stdio.h>
#include <emscripten/heap.h>

typedef struct {
  GtkWidget *window, *button, *entry, *count_label, *text_label;
  int count;
  gboolean painted;
} App;

static void
clicked_cb (GtkButton *button, App *app)
{
  char *text = g_strdup_printf ("Contatore: %d", ++app->count);
  gtk_label_set_label (GTK_LABEL (app->count_label), text);
  g_free (text);
  printf ("STATO contatore=%d\n", app->count);
}

static void
changed_cb (GtkEditable *entry, App *app)
{
  const char *text = gtk_editable_get_text (entry);
  gtk_label_set_label (GTK_LABEL (app->text_label), text);
  printf ("STATO testo=%s\n", text);
}

/* I test cliccano alle coordinate della finestra, che comincia in 0,0 */
static void
print_position (App *app, const char *name, GtkWidget *widget)
{
  graphene_rect_t r;
  if (gtk_widget_compute_bounds (widget, app->window, &r))
    printf ("STATO posizione %s=%.0f,%.0f,%.0f,%.0f\n", name,
            r.origin.x, r.origin.y, r.size.width, r.size.height);
}

static void
after_paint_cb (GdkFrameClock *clock, App *app)
{
  if (app->painted)
    return;
  app->painted = TRUE;
  print_position (app, "bottone", app->button);
  print_position (app, "campo", app->entry);
  printf ("STATO finestra=%dx%d\n", gtk_widget_get_width (app->window),
          gtk_widget_get_height (app->window));
  printf ("STATO memoria=%zu malloc=%zu\n", emscripten_get_heap_size (),
          (size_t) mallinfo ().uordblks);
}

static void
realize_cb (GtkWidget *window, App *app)
{
  g_signal_connect (gtk_widget_get_frame_clock (window), "after-paint",
                    G_CALLBACK (after_paint_cb), app);
}

static void
activate_cb (GtkApplication *gtk_app, App *app)
{
  GtkWidget *box = gtk_box_new (GTK_ORIENTATION_VERTICAL, 12);

  app->window = gtk_application_window_new (gtk_app);
  gtk_window_set_title (GTK_WINDOW (app->window), "Prima finestra");
  gtk_window_maximize (GTK_WINDOW (app->window));
  gtk_widget_set_halign (box, GTK_ALIGN_CENTER);
  gtk_widget_set_valign (box, GTK_ALIGN_CENTER);

  app->button = gtk_button_new_with_label ("Incrementa");
  app->count_label = gtk_label_new ("Contatore: 0");
  app->entry = gtk_entry_new ();
  gtk_entry_set_placeholder_text (GTK_ENTRY (app->entry), "Scrivi qui");
  app->text_label = gtk_label_new ("(vuoto)");

  gtk_box_append (GTK_BOX (box), app->button);
  gtk_box_append (GTK_BOX (box), app->count_label);
  gtk_box_append (GTK_BOX (box), app->entry);
  gtk_box_append (GTK_BOX (box), app->text_label);
  gtk_window_set_child (GTK_WINDOW (app->window), box);

  g_signal_connect (app->button, "clicked", G_CALLBACK (clicked_cb), app);
  g_signal_connect (app->entry, "changed", G_CALLBACK (changed_cb), app);
  g_signal_connect (app->window, "realize", G_CALLBACK (realize_cb), app);

  gtk_window_present (GTK_WINDOW (app->window));
}

int
main (int argc, char **argv)
{
  static App app;
  GtkApplication *gtk_app = gtk_application_new ("org.example.PrimaFinestra",
                                                 G_APPLICATION_NON_UNIQUE);

  setvbuf (stdout, NULL, _IOLBF, 0);
  g_signal_connect (gtk_app, "activate", G_CALLBACK (activate_cb), &app);
  return g_application_run (G_APPLICATION (gtk_app), argc, argv);
}
