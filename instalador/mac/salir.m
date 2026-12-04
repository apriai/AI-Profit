// Cara de reserva si el applet de osacompile no es universal.
// Recibe quit (Dock, Cmd+Q, apagado y cierre de sesión), señala al lanzador
// y espera a que apague el servidor antes de salir. No envía órdenes.
#import <Cocoa/Cocoa.h>
#include <errno.h>
#include <limits.h>
#include <signal.h>
#include <spawn.h>
#include <unistd.h>
#include <sys/wait.h>

extern char **environ;

static pid_t hijo = 0;
static volatile int terminando = 0;

@interface Delegado : NSObject <NSApplicationDelegate>
@end

@implementation Delegado

- (void)applicationDidFinishLaunching:(NSNotification *)nota {
  (void)nota;
  NSString *sh = [[NSBundle mainBundle] pathForResource:@"lanzador" ofType:@"sh"];
  if (sh == nil) {
    [NSApp terminate:nil];
    return;
  }
  char ruta[PATH_MAX];
  strncpy(ruta, sh.fileSystemRepresentation, sizeof(ruta) - 1);
  ruta[sizeof(ruta) - 1] = '\0';
  char *argv[] = {"bash", ruta, NULL};
  posix_spawn_file_actions_t acciones;
  posix_spawn_file_actions_init(&acciones);
  posix_spawn_file_actions_addopen(&acciones, STDOUT_FILENO, "/dev/null", O_WRONLY, 0);
  posix_spawn_file_actions_addopen(&acciones, STDERR_FILENO, "/dev/null", O_WRONLY, 0);
  int rc = posix_spawn(&hijo, "/bin/bash", &acciones, NULL, argv, environ);
  posix_spawn_file_actions_destroy(&acciones);
  if (rc != 0) {
    [NSApp terminate:nil];
    return;
  }
  pid_t pid = hijo;
  dispatch_async(dispatch_get_global_queue(QOS_CLASS_UTILITY, 0), ^{
    int estado = 0;
    waitpid(pid, &estado, 0);
    dispatch_async(dispatch_get_main_queue(), ^{
      if (!terminando) [NSApp terminate:nil];
    });
  });
}

- (NSApplicationTerminateReply)applicationShouldTerminate:(NSApplication *)app {
  if (hijo <= 0) return NSTerminateNow;
  terminando = 1;
  pid_t pid = hijo;
  dispatch_async(dispatch_get_global_queue(QOS_CLASS_USER_INITIATED, 0), ^{
    kill(pid, SIGTERM);
    int listo = 0;
    for (int i = 0; i < 45; i++) {
      int estado = 0;
      pid_t r = waitpid(pid, &estado, WNOHANG);
      if (r == pid || (r < 0 && errno == ECHILD)) {
        listo = 1;
        break;
      }
      usleep(100000);
    }
    if (!listo) {
      kill(pid, SIGKILL);
      waitpid(pid, NULL, 0);
    }
    dispatch_async(dispatch_get_main_queue(), ^{
      [app replyToApplicationShouldTerminate:YES];
    });
  });
  return NSTerminateLater;
}

@end

int main(void) {
  @autoreleasepool {
    NSApplication *app = [NSApplication sharedApplication];
    [app setActivationPolicy:NSApplicationActivationPolicyRegular];
    Delegado *delegado = [Delegado new];
    [app setDelegate:delegado];
    [app run];
  }
  return 0;
}
