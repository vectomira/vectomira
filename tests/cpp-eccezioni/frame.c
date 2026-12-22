/* Un frame C fra chi lancia e chi intercetta, compilato come GLib: senza opzioni per le eccezioni. */
void
c_frame (void (*callback) (void *), void *data)
{
  volatile int after = 0;
  callback (data);
  after = 1;
}
