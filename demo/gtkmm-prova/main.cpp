// Prova dello stack C++ sotto Inkscape: segnali gtkmm, eccezioni, loop annidati, canvas Cairo, dialoghi.
// Ogni esito finisce in console ("STATO ...", "OK ...", "FAIL ..."), per i test.
#include <gtkmm.h>
#include <cmath>
#include <cstdio>
#include <set>
#include <stdexcept>
#include <emscripten/emscripten.h>
#include "spike-mainloop.h"

namespace {

void check(const char* name, bool ok) { printf("%s %s\n", ok ? "OK" : "FAIL", name); }

int alive;
struct Guard
{
  Guard() { alive++; }
  ~Guard() { alive--; }
};

[[gnu::noinline]] void throw_deep(int n)
{
  Guard g;
  Glib::ustring text("frame " + std::to_string(n)); // un distruttore anche nella libreria
  if (n == 0)
    throw std::runtime_error("fondo");
  throw_deep(n - 1);
}

template <class F> bool throws(const char* message, F f)
{
  try { f(); }
  catch (const std::exception& e) { return std::string(e.what()) == message; }
  return false;
}

// Canvas: come quello di Inkscape, un solo nodo Cairo grande quanto l'area, rifatto a ogni movimento.
class Canvas : public Gtk::DrawingArea
{
public:
  Canvas()
  {
    set_expand();
    set_draw_func(sigc::mem_fun(*this, &Canvas::on_draw));
    auto motion = Gtk::EventControllerMotion::create();
    motion->signal_motion().connect([this](double x, double y) {
      m_x = x;
      m_y = y;
      m_last_motion = g_get_monotonic_time();
      queue_draw();
      if (!m_ticking)
      {
        m_ticking = true;
        m_previous = 0;
        m_last_draw = 0;
        add_tick_callback(sigc::mem_fun(*this, &Canvas::on_tick));
      }
    });
    add_controller(motion);
  }

private:
  // Intervallo fra frame, solo mentre il mouse si muove. Alcuni frame non ridisegnano il canvas (non
  // e' ancora arrivato un movimento): per la fluidita' conta disegno_ms, l'intervallo fra ridisegni.
  bool on_tick(const Glib::RefPtr<Gdk::FrameClock>&)
  {
    const gint64 now = g_get_monotonic_time();
    if (now - m_last_motion > 300000)
      return m_ticking = false;
    if (m_previous)
    {
      const double ms = (now - m_previous) / 1000.0;
      m_sum += ms;
      m_max = std::max(m_max, ms);
      m_frames++;
      if (m_sum >= 1000)
      {
        printf("STATO canvas_ms_medio=%.1f max=%.1f frame=%d disegni=%d disegno_ms=%.1f disegno_max=%.1f "
               "registrazione_ms=%.2f area=%dx%d\n",
          m_sum / m_frames, m_max, m_frames, m_draws, m_draws ? m_gap_sum / m_draws : 0, m_gap_max, m_draws ? m_draw_ms / m_draws : 0, get_width(), get_height());
        m_sum = m_max = m_draw_ms = m_gap_sum = m_gap_max = 0;
        m_frames = m_draws = 0;
      }
    }
    m_previous = now;
    return true;
  }

  // GTK registra i comandi e li disegna piu' tardi, nel renderer: il tempo misurato qui e' solo la
  // registrazione (registrazione_ms)
  void on_draw(const Cairo::RefPtr<Cairo::Context>& cr, int width, int height)
  {
    const double start = emscripten_get_now();
    if (m_previous && m_last_draw > 0)
    {
      m_gap_sum += start - m_last_draw;
      m_gap_max = std::max(m_gap_max, start - m_last_draw);
    }
    m_last_draw = start;
    cr->set_source_rgb(1, 1, 1);
    cr->paint();

    cr->set_line_width(1);
    cr->set_source_rgb(0.85, 0.87, 0.9);
    for (int x = 0; x < width; x += 20) { cr->move_to(x + 0.5, 0); cr->line_to(x + 0.5, height); }
    for (int y = 0; y < height; y += 20) { cr->move_to(0, y + 0.5); cr->line_to(width, y + 0.5); }
    cr->stroke();

    for (int i = 0; i < 200; i++)
    {
      const double x = (i * 137) % std::max(width, 1), y = (i * 89) % std::max(height, 1), r = 12 + i % 40;
      if (i % 2)
        cr->arc(x, y, r, 0, 2 * M_PI);
      else
      {
        cr->move_to(x - r, y);
        cr->curve_to(x, y - 2 * r, x + r, y + 2 * r, x + 2 * r, y);
        cr->close_path();
      }
      cr->set_source_rgba((i % 7) / 7.0, (i % 5) / 5.0, (i % 11) / 11.0, 0.6);
      cr->fill_preserve();
      cr->set_source_rgb(0.2, 0.2, 0.2);
      cr->stroke();
    }

    if (!m_layout)
      m_layout = create_pango_layout("Testo sul canvas: gtkmm, cairomm e pangomm in WebAssembly");
    cr->set_source_rgb(0, 0, 0);
    for (int i = 0; i < 10; i++)
    {
      cr->move_to(40 + 30 * i, 40 + 60 * i);
      m_layout->show_in_cairo_context(cr);
    }

    if (m_x >= 0)
    {
      cr->set_source_rgb(1, 0, 0);
      cr->set_line_width(2);
      cr->move_to(m_x, 0); cr->line_to(m_x, height);
      cr->move_to(0, m_y); cr->line_to(width, m_y);
      cr->arc(m_x, m_y, 10, 0, 2 * M_PI);
      cr->stroke();
    }
    m_draw_ms += emscripten_get_now() - start;
    m_draws++;
  }

  Glib::RefPtr<Pango::Layout> m_layout;
  double m_x = -1, m_y = -1, m_sum = 0, m_max = 0, m_draw_ms = 0;
  double m_gap_sum = 0, m_gap_max = 0, m_last_draw = 0;
  gint64 m_last_motion = 0, m_previous = 0;
  int m_frames = 0, m_draws = 0;
  bool m_ticking = false;
};

class Window : public Gtk::ApplicationWindow
{
public:
  Window()
  {
    set_title("Prova gtkmm");
    maximize();
    m_click.signal_clicked().connect([this] {
      m_count_label.set_text(Glib::ustring::compose("Clic: %1", ++m_count));
      printf("STATO click=%d\n", m_count);
    });
    m_entry.signal_changed().connect([this] {
      m_text_label.set_text(m_entry.get_text());
      printf("STATO testo=%s\n", m_entry.get_text().c_str());
    });
    m_throw.signal_clicked().connect(sigc::mem_fun(*this, &Window::on_exceptions));
    m_open.signal_clicked().connect(sigc::mem_fun(*this, &Window::on_open_dialog));

    m_count_label.set_text("Clic: 0");
    m_text_label.set_text("(vuoto)");
    m_entry.set_placeholder_text("Scrivi qui");
    m_bar.set_margin(6);
    for (Gtk::Widget* w : std::initializer_list<Gtk::Widget*>{
           &m_click, &m_count_label, &m_entry, &m_text_label, &m_throw, &m_open, &m_file_label })
      m_bar.append(*w);
    m_box.append(m_bar);
    m_box.append(m_canvas);
    set_child(m_box);

    // Coordinate per i test: etichette, campi e canvas di tutte le finestre, quando cambiano
    Glib::signal_timeout().connect([this] { dump_positions(); return true; }, 250);
  }

private:
  void on_exceptions()
  {
    check("eccezione-semplice", throws("prima", [] { throw std::runtime_error("prima"); }));
    check("eccezione-distruttori", throws("fondo", [] { throw_deep(20); }) && alive == 0);

    // In un callback del main loop, dopo che il poll ha gia' sospeso piu' volte
    const guint before = spike_mainloop_get_suspensions();
    Glib::signal_timeout().connect_once([this, before] {
      const guint suspended = spike_mainloop_get_suspensions() - before;
      printf("STATO sospensioni-prima-del-lancio=%u\n", suspended);
      check("eccezione-dopo-sospensione", suspended > 0 && throws("dopo", [] { throw std::runtime_error("dopo"); }));
      on_nested_loop();
    }, 100);
  }

  void on_nested_loop()
  {
    guint suspended = 0;
    const bool ok = throws("dopo il loop", [&] {
      Guard g;
      const guint before = spike_mainloop_get_suspensions();
      auto loop = Glib::MainLoop::create();
      Glib::signal_timeout().connect_once([loop] { loop->quit(); }, 100);
      loop->run();
      suspended = spike_mainloop_get_suspensions() - before;
      throw std::runtime_error("dopo il loop");
    });
    printf("STATO sospensioni-nel-loop-annidato=%u\n", suspended);
    check("eccezione-loop-annidato", ok && suspended > 0 && alive == 0);

    bool caught = false;
    try { Glib::KeyFile::create()->load_from_data("non [valido"); }
    catch (const Glib::KeyFileError& e)
    {
      printf("STATO glib-error=%s\n", e.what());
      caught = e.code() == Glib::KeyFileError::Code::PARSE;
    }
    check("eccezione-glib-keyfile", caught);

    caught = false;
    try
    {
      char* data = nullptr;
      gsize size = 0;
      Gio::File::create_for_path("/non/esiste")->load_contents(data, size);
    }
    catch (const Gio::Error& e)
    {
      printf("STATO gio-error=%s\n", e.what());
      caught = e.code() == Gio::Error::Code::NOT_FOUND;
    }
    check("eccezione-gio-file", caught);

    // Non intercettata nell'handler: la ferma glibmm prima dei frame C di GObject
    static bool escaped;
    escaped = false;
    auto handler = Glib::add_exception_handler([] {
      try { throw; }
      catch (const std::runtime_error& e) { escaped = std::string(e.what()) == "sfuggita"; }
    });
    Gtk::Button button;
    button.signal_clicked().connect([] { throw std::runtime_error("sfuggita"); });
    g_signal_emit_by_name(button.gobj(), "clicked");
    handler.disconnect();
    check("eccezione-sfuggita-a-un-segnale", escaped);
    puts("STATO eccezioni=fine");
  }

  void on_open_dialog()
  {
    m_dialog = std::make_unique<Gtk::Window>();
    m_dialog->set_title("Dialogo modale");
    m_dialog->set_transient_for(*this);
    m_dialog->set_modal();
    m_dialog->set_default_size(360, 160);
    auto open = Gtk::make_managed<Gtk::Button>("Apri file");
    open->set_halign(Gtk::Align::CENTER);
    open->set_valign(Gtk::Align::CENTER);
    open->signal_clicked().connect(sigc::mem_fun(*this, &Window::on_open_file));
    m_dialog->set_child(*open);
    m_dialog->present();
  }

  void on_open_file()
  {
    auto dialog = Gtk::FileDialog::create();
    dialog->set_title("Scegli un file");
    dialog->set_initial_folder(Gio::File::create_for_path("/home/web_user"));
    puts("STATO file-dialog=aperto");
    dialog->open(*m_dialog, [this, dialog](const Glib::RefPtr<Gio::AsyncResult>& result) {
      try
      {
        const auto file = dialog->open_finish(result);
        printf("STATO file=%s\n", file->get_path().c_str());
        printf("STATO contenuto=%s\n", Glib::file_get_contents(file->get_path()).c_str());
        m_file_label.set_text(file->get_path());
      }
      catch (const Glib::Error& e) { printf("STATO file-errore=%s\n", e.what()); }
      m_dialog->close();
    });
  }

  void dump_widget(Gtk::Window& window, Gtk::Widget& widget, std::set<std::string>& lines)
  {
    std::string name;
    if (auto label = dynamic_cast<Gtk::Label*>(&widget)) name = label->get_text();
    else if (auto text = dynamic_cast<Gtk::Inscription*>(&widget)) name = text->get_text();
    else if (dynamic_cast<Gtk::Entry*>(&widget)) name = "[campo]";
    else if (dynamic_cast<Gtk::DrawingArea*>(&widget)) name = "[canvas]";
    if (!name.empty() && widget.get_mapped())
      if (const auto r = widget.compute_bounds(window))
      {
        double dx = 0, dy = 0;
        window.get_surface_transform(dx, dy);
        lines.insert(Glib::ustring::sprintf("%s|%s|%.0f,%.0f,%d,%d", window.get_title(), name,
          r->get_x() + dx, r->get_y() + dy, widget.get_width(), widget.get_height()));
      }
    for (auto child = widget.get_first_child(); child; child = child->get_next_sibling())
      dump_widget(window, *child, lines);
  }

  void dump_positions()
  {
    std::set<std::string> lines;
    for (auto window : Gtk::Window::list_toplevels())
      dump_widget(*window, *window, lines);
    for (const auto& line : lines)
      if (!m_positions.count(line))
        printf("POSIZIONE %s\n", line.c_str());
    m_positions.swap(lines);
  }

  int m_count = 0;
  std::set<std::string> m_positions;
  Gtk::Box m_box{ Gtk::Orientation::VERTICAL }, m_bar{ Gtk::Orientation::HORIZONTAL, 12 };
  Gtk::Button m_click{ "Conta" }, m_throw{ "Eccezioni" }, m_open{ "Apri dialogo" };
  Gtk::Label m_count_label, m_text_label, m_file_label;
  Gtk::Entry m_entry;
  Canvas m_canvas;
  std::unique_ptr<Gtk::Window> m_dialog;
};

} // namespace

int main(int argc, char** argv)
{
  setvbuf(stdout, nullptr, _IOLBF, 0);
  Glib::file_set_contents("/home/web_user/uno.txt", "primo file");
  Glib::file_set_contents("/home/web_user/due.txt", "secondo file");
  auto app = Gtk::Application::create("org.example.GtkmmProva", Gio::Application::Flags::NON_UNIQUE);
  return app->make_window_and_run<Window>(argc, argv);
}
