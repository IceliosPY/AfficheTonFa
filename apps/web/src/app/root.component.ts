import { Component, computed, inject, signal } from '@angular/core';
import { DomSanitizer } from '@angular/platform-browser';
import { RouterOutlet } from '@angular/router';
import { IncorrectAccessCode } from './protected-archive';
import { SiteAccess } from './site-access';

@Component({
  selector: 'atf-root', standalone: true, imports: [RouterOutlet],
  template: `
    @if (access.content()) {
      @if (documentUrl(); as url) {
        <iframe class="protected-document" [src]="url" title="Document AfficheTonFa"
          sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox allow-top-navigation-by-user-activation"></iframe>
      } @else {
        <router-outlet />
      }
    } @else {
      <main class="access-screen">
        <form class="access-card" (submit)="unlock($event, password)">
          <div class="access-brand">
            <img src="assets/logo-affiche-ton-fa.png" width="52" height="44" alt="">
            <h1>AfficheTonFa</h1>
          </div>
          <label for="access-password">Mot de passe</label>
          <input #password id="access-password" type="password" autocomplete="current-password" required autofocus>
          <button type="submit" [disabled]="pending()">{{ pending() ? 'Déverrouillage…' : 'Déverrouiller' }}</button>
          <p role="alert" [hidden]="!error()">{{ error() }}</p>
        </form>
      </main>
    }
  `,
})
export class RootComponent {
  readonly access = inject(SiteAccess);
  private readonly sanitizer = inject(DomSanitizer);
  private readonly requestedPath = location.pathname.slice(new URL(document.baseURI).pathname.length);
  readonly pending = signal(false);
  readonly error = signal('');
  readonly documentUrl = computed(() => {
    const url = this.access.content()?.pageUrl(this.requestedPath);
    return url ? this.sanitizer.bypassSecurityTrustResourceUrl(url) : undefined;
  });

  async unlock(event: Event, field: HTMLInputElement): Promise<void> {
    event.preventDefault();
    if (this.pending() || !field.value) return;
    const password = field.value;
    field.value = '';
    this.error.set('');
    this.pending.set(true);
    try {
      await this.access.unlock(password);
    } catch (error) {
      this.error.set(error instanceof IncorrectAccessCode ? 'Mot de passe incorrect.' : 'Impossible d’ouvrir le contenu protégé.');
      field.focus();
    } finally {
      this.pending.set(false);
    }
  }
}
