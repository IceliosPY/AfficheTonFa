import { Injectable, signal } from '@angular/core';
import { unlockPublishedContent, type PublishedContent } from './published-content';

@Injectable({ providedIn: 'root' })
export class SiteAccess {
  private readonly unlocked = signal<PublishedContent | null>(null);
  readonly content = this.unlocked.asReadonly();

  async unlock(password: string): Promise<void> {
    this.unlocked.set(await unlockPublishedContent(password));
  }
}
