/* Funzioni che gli header di Emscripten 7.0.5 dichiarano ma la libc non contiene.
 * GLib le trova in configurazione; il linker le cerca perche' GTK raggiunge quel codice.
 * Ognuna risponde "non disponibile", e GLib passa alla sua alternativa. */
#define _GNU_SOURCE
#include <errno.h>
#include <netdb.h>
#include <pthread.h>
#include <resolv.h>
#include <sched.h>

/* g_get_num_processors(): ripiega su sysconf() */
int
pthread_getaffinity_np (pthread_t thread, size_t size, cpu_set_t *set)
{
  return ENOSYS;
}

int
__sched_cpucount (size_t size, const cpu_set_t *set)
{
  return 0;
}

/* GThreadedResolver, record DNS: la ricerca fallisce */
int
res_query (const char *name, int class, int type, unsigned char *answer, int len)
{
  h_errno = NO_RECOVERY;
  return -1;
}
