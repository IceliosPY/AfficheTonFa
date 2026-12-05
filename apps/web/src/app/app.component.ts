import { CommonModule } from '@angular/common';
import { ChangeDetectorRef, Component, ElementRef, HostListener, inject, OnInit, ViewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { relationParticipants, type BoardFilters, type GraphEdge, type GraphNode, type InvestigationGraph, type NodeCategory } from '@affichetonfa/shared-types';
import { BoardCanvasComponent } from './board-canvas.component';
import { MindMapComponent, type MindMapMove, type MindMapOffset } from './mind-map.component';
import { matchesNodeQuery } from './node-search';
import { SiteAccess } from './site-access';

const categoryLabels: Record<NodeCategory, string> = {
  organization: 'Organisations', person: 'Personnes', case: 'Affaires', event: 'Événements', document: 'Documents',
};

const boardViewEnabled = false;
const mindMapOffsetsKey = 'atf.mindMapOffsets';
const mindMapPortraitSizeKey = 'atf.mindMapPortraitSize';
const mindMapPortraitSizeRange = { min: 70, max: 250, step: 5, defaultValue: 100 };
const viewOptions = [
  { id: 'mind', label: 'Carte mentale', description: 'Réseau de points en trois dimensions.' },
  { id: 'board', label: 'Tableau 3D', description: 'Fiches épinglées sur le tableau.' },
  { id: 'document', label: 'Fiches', description: 'Portraits par ordre alphabétique.' },
] as const;
type ViewMode = typeof viewOptions[number]['id'];

function normalizePortraitSize(value: number): number {
  const { min, max, step, defaultValue } = mindMapPortraitSizeRange;
  if (!Number.isFinite(value)) return defaultValue;
  const rounded = min + Math.round((value - min) / step) * step;
  return Math.min(max, Math.max(min, rounded));
}

@Component({
  selector: 'atf-main',
  standalone: true,
  imports: [CommonModule, FormsModule, BoardCanvasComponent, MindMapComponent],
  template: `
    <div class="app-shell">
      <header class="topbar">
        <div class="brand-small">
          <img class="mark" src="assets/logo-affiche-ton-fa.png" width="34" height="30" alt="AfficheTonFa">
          <span aria-hidden="true">AFFICHE<span>TONFA</span></span>
        </div>
        <div class="context"><span class="eyebrow">DOSSIER ACTIF</span><strong>{{ graph?.title || 'Chargement…' }}</strong></div>
        <div class="top-actions">
          <div class="view-switch" aria-label="Choisir la présentation">
            <button *ngFor="let view of availableViews" type="button" (click)="viewMode = view.id" [class.active]="viewMode === view.id" [attr.aria-pressed]="viewMode === view.id">{{ view.label }}</button>
          </div>
          <button type="button" class="settings-button" (click)="settingsOpen = true" [class.active]="settingsOpen" [attr.aria-expanded]="settingsOpen" aria-haspopup="dialog">⚙ Paramètres</button>
        </div>
      </header>

      <aside class="left-panel">
        <div class="brand">
          <img class="mark" src="assets/logo-affiche-ton-fa.png" width="70" height="56" alt="">
          <h1>AFFICHE<br><span>TONFA</span></h1>
        </div>
        <p class="manifesto">Cartographie documentaire<br>des réseaux et des faits.</p>
        <label class="search">
          <span>RECHERCHER</span>
          <input [(ngModel)]="query" (ngModelChange)="applyFilters()" placeholder="Nom, document, relation…">
          <i aria-hidden="true">⌕</i>
        </label>
        <nav class="categories" aria-label="Filtres par catégorie">
          <button *ngFor="let category of categories" type="button" (click)="toggleCategory(category)" [class.active]="activeCategories.has(category)">
            <span class="dot" [attr.data-category]="category"></span>{{ categoryLabels[category] }}<b>{{ count(category) }}</b>
          </button>
        </nav>
        <div class="results" *ngIf="query">
          <span class="section-label">RÉSULTATS</span>
          <button *ngFor="let node of searchResults" type="button" (click)="focus(node)"><small>{{ categoryLabels[node.category] }}</small><strong>{{ node.label }}</strong></button>
          <p *ngIf="searchResults.length === 0">Aucun résultat.</p>
        </div>
        <div class="notice"><span>CARTE PERSONNELLE</span><p>Les fiches et relations reflètent la ligne éditoriale de cette page.</p></div>
      </aside>

      <main #workspace class="workspace" [class.document-workspace]="viewMode === 'document'" [class.with-details]="selectedNode || selectedEdge">
        <div class="workspace-view">
          <div class="board-meta">
            <span>{{ graph?.nodes?.length || 0 }} FICHES</span>
            <span>● CARTE PERSONNELLE EN ÉVOLUTION</span>
          </div>
          <atf-mind-map #mindMap *ngIf="viewMode === 'mind'" [referenceViewport]="workspace" [graph]="graph" [filters]="filters"
            [selectedNodeId]="selectedNode?.id" [selectedEdgeId]="selectedEdge?.id" [labelMode]="mindMapLabelMode"
            [focusRequest]="mindMapFocusRequest" [portraitScale]="mindMapPortraitSize / 100"
            [positionOffsets]="mindMapOffsets" (nodeMoved)="moveMindMapNode($event)"
            (nodeSelected)="selectNode($event)" (edgeSelected)="selectEdge($event)"></atf-mind-map>
          <atf-board-canvas #board *ngIf="boardViewEnabled && viewMode === 'board'" [filters]="filters" [selectedNodeId]="selectedNode?.id" (graphLoaded)="onGraph($event)" (nodeSelected)="selectNode($event)" (edgeSelected)="selectEdge($event)"></atf-board-canvas>
          <section class="document-view" *ngIf="viewMode === 'document'" aria-label="Portraits par ordre alphabétique">
            <button #documentCard class="document-card" *ngFor="let node of filteredNodes" type="button" (click)="selectNode(node, documentCard)"
              [attr.aria-label]="node.label" [attr.aria-pressed]="selectedNode?.id === node.id">
              <ng-container *ngTemplateOutlet="portraitAvatar; context: { $implicit: node }"></ng-container>
              <span class="document-card-copy">
                <small [attr.data-category]="node.category">{{ categoryLabels[node.category] }}</small>
                <strong>{{ node.label }}</strong>
                <span *ngIf="node.description">{{ node.description }}</span>
              </span>
            </button>
            <p class="document-empty" *ngIf="graph && filteredNodes.length === 0">Aucune fiche ne correspond à la recherche.</p>
          </section>
          <div class="controls-hint" *ngIf="boardViewEnabled && viewMode === 'board'"><kbd>⇧</kbd> + glisser une fiche · molette pour zoomer · flèches au clavier</div>
        </div>

        <aside class="detail-panel" *ngIf="selectedNode || selectedEdge" aria-labelledby="detail-title" aria-live="polite">
          <header class="detail-toolbar">
            <div class="detail-identity" *ngIf="selectedNode as node; else relationToolbar">
              <ng-container *ngTemplateOutlet="portraitAvatar; context: { $implicit: node }"></ng-container>
              <div>
                <span class="detail-type" [attr.data-category]="node.category">{{ categoryLabels[node.category] }}</span>
                <h2 id="detail-title">{{ node.label }}</h2>
              </div>
            </div>
            <ng-template #relationToolbar>
              <span class="detail-type">Relation</span>
              <button *ngIf="relationFromNode as node" class="portrait-back" type="button" (click)="selectNode(node)">← Retour au portrait</button>
            </ng-template>
            <button #detailClose class="close" type="button" (click)="closeDetails()" aria-label="Fermer le panneau">×</button>
          </header>
          <div #detailContent class="detail-content">
            <ng-container *ngIf="selectedNode as node">
              <p *ngIf="node.description" class="lead portrait-description">{{ node.description }}</p>
              <div class="portrait-overview">
                <section class="portrait-section" *ngIf="relatedEdges(node.id) as relations" aria-labelledby="portrait-relations">
                  <h3 id="portrait-relations">Relations directes</h3>
                  <button *ngIf="viewMode === 'mind' && relations.length" class="portrait-back portrait-map-focus"
                    type="button" (click)="frameMindMap(node.id)">Cadrer les relations</button>
                  <p *ngIf="!relations.length">Aucune relation directe.</p>
                  <button class="portrait-link" *ngFor="let edge of relations" type="button" (click)="openPortraitRelation(edge, node)">
                    <span><strong>{{ relatedNodeLabel(edge, node.id) }}</strong><small>{{ edge.label }}</small></span><b aria-hidden="true">→</b>
                  </button>
                </section>
                <section class="portrait-section" aria-labelledby="portrait-notes">
                  <h3 id="portrait-notes">À savoir</h3>
                  <p *ngIf="!node.personalPositions?.length && !node.informationSections?.length">Aucune information complémentaire.</p>
                  <ul *ngIf="node.personalPositions?.length">
                    <li *ngFor="let position of node.personalPositions">{{ position }}</li>
                  </ul>
                  <section class="portrait-information" *ngFor="let section of node.informationSections">
                    <h4>{{ section.title }}</h4>
                    <a *ngIf="section.detailUrl as url" class="portrait-information-link" [href]="content()?.pageUrl(url) ?? url" target="_blank" rel="noreferrer">Lire le dossier détaillé</a>
                    <dl *ngIf="section.items.length" class="information-list">
                      <div *ngFor="let item of section.items"><dt>{{ item.label }}</dt><dd>{{ item.value }}</dd></div>
                    </dl>
                    <video *ngIf="section.videoUrl && content()?.videoUrl(section.videoUrl) as video" [src]="video"
                      controls playsinline preload="metadata" aria-label="Extrait vidéo"></video>
                  </section>
                </section>
              </div>
              <ng-container *ngTemplateOutlet="detailSources; context: { $implicit: node.sources }"></ng-container>
            </ng-container>
            <ng-container *ngIf="selectedEdge as edge">
              <h2 id="detail-title" class="relation-title">{{ edge.label }}</h2>
              <p class="lead">{{ edge.description }}</p>
              <div class="relation-route" *ngIf="relationParticipants(edge) as participants" [class.relation-group]="participants.length === 3" role="group" aria-label="Participants">
                <ng-container *ngFor="let id of participants; let first = first">
                  <span *ngIf="!first && participants.length === 2" aria-hidden="true">→</span>
                  <button type="button" (click)="openRelatedPortrait(id)">{{ nodeLabel(id) }}</button>
                </ng-container>
              </div>
              <figure *ngIf="edge.illustration as illustration" #figure class="relation-illustration">
                <img [src]="illustration.url" [alt]="illustration.alt" referrerpolicy="no-referrer" (load)="figure.hidden = false" (error)="figure.hidden = true">
                <figcaption *ngIf="illustration.caption">{{ illustration.caption }}</figcaption>
              </figure>
              <ng-container *ngTemplateOutlet="detailSources; context: { $implicit: edge.sources }"></ng-container>
            </ng-container>
          </div>
        </aside>
        <ng-template #detailSources let-sources>
          <section *ngIf="sources?.length" class="detail-section detail-sources" aria-labelledby="detail-sources-title">
            <h3 id="detail-sources-title">Sources</h3>
            <ul>
              <li *ngFor="let source of sources">
                <a *ngIf="source.url; else sourceTitle" [href]="source.url" target="_blank" rel="noreferrer">{{ source.title }}</a>
                <ng-template #sourceTitle>{{ source.title }}</ng-template>
                <small>{{ source.publisher }}</small>
              </li>
            </ul>
          </section>
        </ng-template>
        <ng-template #portraitAvatar let-node>
          <span class="portrait-avatar" [attr.data-category]="node.category" aria-hidden="true">
            <span>{{ node.label[0] }}</span>
            <img *ngIf="node.imageUrl" #image [src]="node.imageUrl" alt="" (error)="image.hidden = true">
          </span>
        </ng-template>
      </main>

      <div class="settings-backdrop" *ngIf="settingsOpen" (click)="settingsOpen = false"></div>
      <aside class="settings-panel" [class.open]="settingsOpen" role="dialog" aria-modal="true" aria-labelledby="settings-title">
        <header class="settings-header">
          <div><span class="settings-eyebrow">PRÉFÉRENCES</span><h2 id="settings-title">Paramètres</h2></div>
          <button class="settings-close" type="button" (click)="settingsOpen = false" aria-label="Fermer les paramètres">×</button>
        </header>
        <div class="settings-layout">
          <nav class="settings-menu" aria-label="Rubriques des paramètres">
            <button type="button" (click)="settingsSection = 'display'" [class.active]="settingsSection === 'display'"
              [attr.aria-current]="settingsSection === 'display' ? 'true' : null"><span aria-hidden="true">◉</span><strong>Affichage</strong><small>Carte et libellés</small></button>
            <button type="button" (click)="settingsSection = 'bubbles'" [class.active]="settingsSection === 'bubbles'"
              [attr.aria-current]="settingsSection === 'bubbles' ? 'true' : null"><span aria-hidden="true">○</span><strong>Bulles</strong><small>Taille des portraits</small></button>
            <button type="button" (click)="settingsSection = 'navigation'" [class.active]="settingsSection === 'navigation'"
              [attr.aria-current]="settingsSection === 'navigation' ? 'true' : null"><span aria-hidden="true">◇</span><strong>Navigation</strong><small>Vue au démarrage</small></button>
            <button type="button" class="reset-settings" (click)="resetSettings()"><span>↺</span><strong>Réinitialiser</strong><small>Valeurs par défaut</small></button>
          </nav>
          <div class="settings-content">
            <section *ngIf="settingsSection === 'display'">
              <span class="settings-section-number">01 / AFFICHAGE</span>
              <h3>Carte à points</h3>
              <p>Choisissez quand les noms apparaissent autour des points.</p>
              <div class="setting-options" role="radiogroup" aria-label="Affichage des noms">
                <button type="button" role="radio" [attr.aria-checked]="mindMapLabelMode === 'nearby'" [class.selected]="mindMapLabelMode === 'nearby'" (click)="setMindMapLabelMode('nearby')">
                  <span>Selon la proximité</span><small>Les noms apparaissent lorsque vous vous rapprochez.</small>
                </button>
                <button type="button" role="radio" [attr.aria-checked]="mindMapLabelMode === 'always'" [class.selected]="mindMapLabelMode === 'always'" (click)="setMindMapLabelMode('always')">
                  <span>Toujours visibles</span><small>Les noms restent affichés quelle que soit la distance.</small>
                </button>
              </div>
            </section>
            <section *ngIf="settingsSection === 'display'">
              <h3>Positions des bulles</h3>
              <p>Maintenez une bulle appuyée, puis faites-la glisser.</p>
              <div class="setting-options" role="radiogroup" aria-label="Positions des bulles au démarrage">
                <button type="button" role="radio" [attr.aria-checked]="rememberMindMapPositions" [class.selected]="rememberMindMapPositions" (click)="setRememberMindMapPositions(true)">
                  <span>Conserver les positions</span><small>La disposition est enregistrée dans ce navigateur.</small>
                </button>
                <button type="button" role="radio" [attr.aria-checked]="!rememberMindMapPositions" [class.selected]="!rememberMindMapPositions" (click)="setRememberMindMapPositions(false)">
                  <span>Revenir à l’origine au démarrage</span><small>Les déplacements restent visibles pendant cette visite.</small>
                </button>
              </div>
              <p class="storage-message" *ngIf="mindMapStorageError" role="status">Le navigateur n’a pas pu enregistrer ce réglage.</p>
            </section>
            <section *ngIf="settingsSection === 'bubbles'">
              <div class="setting-range-heading">
                <h3><label for="mind-map-portrait-size">Taille des bulles</label></h3>
                <output for="mind-map-portrait-size" aria-hidden="true">{{ mindMapPortraitSize }} %</output>
              </div>
              <input #portraitSize class="setting-range" id="mind-map-portrait-size" type="range"
                min="${mindMapPortraitSizeRange.min}" max="${mindMapPortraitSizeRange.max}" step="${mindMapPortraitSizeRange.step}"
                [value]="mindMapPortraitSize.toString()" [attr.aria-valuetext]="mindMapPortraitSize + ' % de la taille standard'"
                (input)="setMindMapPortraitSize(portraitSize.valueAsNumber)">
            </section>
            <section *ngIf="settingsSection === 'navigation'">
              <span class="settings-section-number">02 / NAVIGATION</span>
              <h3>Vue au démarrage</h3>
              <p>Cette vue sera ouverte automatiquement lors de votre prochaine visite.</p>
              <div class="setting-options" role="radiogroup" aria-label="Vue au démarrage">
                <button *ngFor="let view of availableViews" type="button" role="radio" [attr.aria-checked]="defaultViewMode === view.id" [class.selected]="defaultViewMode === view.id" (click)="setDefaultViewMode(view.id)">
                  <span>{{ view.label }}</span><small>{{ view.description }}</small>
                </button>
              </div>
            </section>
          </div>
        </div>
      </aside>


      <footer class="site-footer">
        <div class="site-footer-inner">
          <p class="project-credit">
            <img src="assets/logo-transfem-era.png" width="40" height="40" alt="">
            <span>Un projet de Transfem Era</span>
          </p>
          <nav aria-label="Liens de pied de page">
            <a [href]="content()?.pageUrl('assets/nodes/credits.html')" target="_blank" rel="noreferrer">Crédits images</a>
            <a href="https://github.com/IceliosPY/AfficheTonFa" target="_blank" rel="noreferrer">Code source</a>
          </nav>
        </div>
      </footer>
    </div>
  `,
  styleUrls: ['./app.component.scss', './portrait-panel.scss'],
})
export class AppComponent implements OnInit {
  @ViewChild('board') board?: BoardCanvasComponent;
  @ViewChild('mindMap') mindMap?: MindMapComponent;
  @ViewChild('detailContent') private detailContent?: ElementRef<HTMLElement>;
  @ViewChild('detailClose') set detailClose(button: ElementRef<HTMLButtonElement> | undefined) {
    if (this.documentReturnFocus?.isConnected) button?.nativeElement.focus({ preventScroll: true });
  }
  private documentReturnFocus?: HTMLButtonElement;
  readonly content = inject(SiteAccess).content;
  readonly categories: NodeCategory[] = ['organization', 'person', 'case', 'event', 'document'];
  readonly categoryLabels = categoryLabels;
  readonly relationParticipants = relationParticipants;
  readonly boardViewEnabled = boardViewEnabled;
  readonly availableViews = viewOptions.filter(({ id }) => id !== 'board' || boardViewEnabled);
  graph?: InvestigationGraph;
  selectedNode: GraphNode | null = null;
  selectedEdge: GraphEdge | null = null;
  relationFromNode: GraphNode | null = null;
  query = '';
  activeCategories = new Set<NodeCategory>();
  filters: BoardFilters = {};
  viewMode: ViewMode = 'mind';
  settingsOpen = false;
  settingsSection: 'display' | 'bubbles' | 'navigation' = 'display';
  mindMapLabelMode: 'nearby' | 'always' = 'nearby';
  mindMapPortraitSize = mindMapPortraitSizeRange.defaultValue;
  mindMapFocusRequest?: { id: string };
  mindMapOffsets = new Map<string, MindMapOffset>();
  rememberMindMapPositions = false;
  mindMapStorageError = false;
  defaultViewMode: ViewMode = 'mind';

  constructor(private readonly changeDetector: ChangeDetectorRef) {}

  ngOnInit(): void {
    try {
      if (localStorage.getItem('atf.mindMapLabelMode') === 'always') this.mindMapLabelMode = 'always';
      const savedSize = localStorage.getItem(mindMapPortraitSizeKey);
      if (savedSize?.trim()) this.mindMapPortraitSize = normalizePortraitSize(Number(savedSize));
      const storedView = localStorage.getItem('atf.defaultViewMode');
      const availableView = this.availableViews.find(({ id }) => id === storedView);
      if (availableView) this.defaultViewMode = this.viewMode = availableView.id;
      const savedOffsets = localStorage.getItem(mindMapOffsetsKey);
      const offsets: unknown = savedOffsets === null ? null : JSON.parse(savedOffsets);
      if (Array.isArray(offsets)) {
        this.rememberMindMapPositions = true;
        for (const entry of offsets) {
          if (!Array.isArray(entry)) continue;
          const [id, offset] = entry;
          if (typeof id === 'string' && Array.isArray(offset) && offset.length === 3 && offset.every(Number.isFinite)) {
            this.mindMapOffsets.set(id, [offset[0], offset[1], offset[2]]);
          }
        }
      }
    } catch { /* Le stockage peut être désactivé par le navigateur. */ }
    this.graph = this.content()?.graph();
  }

  @HostListener('document:keydown.escape')
  handleEscape(): void {
    if (this.settingsOpen) this.settingsOpen = false;
    else if (this.selectedNode || this.selectedEdge) this.closeDetails();
    else if (this.mindMap?.focusedNode()) this.mindMap.resetView();
  }

  get searchResults(): GraphNode[] {
    return this.query.trim() ? this.filteredNodes.slice(0, 8) : [];
  }

  get filteredNodes(): GraphNode[] {
    const query = this.query.trim().toLocaleLowerCase('fr');
    return (this.graph?.nodes ?? [])
      .filter((node) => (!this.activeCategories.size || this.activeCategories.has(node.category)) && matchesNodeQuery(node, query))
      .sort((left, right) => left.label.localeCompare(right.label, 'fr'));
  }

  onGraph(graph: InvestigationGraph): void { this.graph = graph; }
  selectNode(node: GraphNode | null, documentCard?: HTMLButtonElement): void {
    if (documentCard) this.documentReturnFocus = documentCard;
    this.selectedNode = node;
    this.selectedEdge = null;
    this.mindMapFocusRequest = undefined;
    this.relationFromNode = null;
    this.detailContent?.nativeElement.scrollTo(0, 0);
  }
  selectEdge(edge: GraphEdge | null): void {
    this.selectedEdge = edge;
    this.selectedNode = null;
    this.mindMapFocusRequest = undefined;
    this.relationFromNode = null;
    this.detailContent?.nativeElement.scrollTo(0, 0);
  }
  openPortraitRelation(edge: GraphEdge, node: GraphNode): void {
    this.selectEdge(edge);
    this.relationFromNode = node;
  }
  openRelatedPortrait(id: string): void {
    const node = this.graph?.nodes.find((candidate) => candidate.id === id);
    if (!node) return;
    const categoryHidden = this.activeCategories.size > 0 && !this.activeCategories.has(node.category);
    const queryHidesNode = !matchesNodeQuery(node, this.query.trim().toLocaleLowerCase('fr'));
    if (categoryHidden) this.activeCategories.clear();
    if (queryHidesNode) this.query = '';
    if (categoryHidden || queryHidesNode) this.applyFilters();
    this.focus(node);
  }
  closeDetails(): void {
    const card = this.documentReturnFocus;
    this.documentReturnFocus = undefined;
    this.selectNode(null);
    this.board?.selectNode('');
    this.board?.selectEdge('');
    if (card?.isConnected) {
      this.changeDetector.detectChanges();
      card.focus({ preventScroll: true });
    }
  }
  focus(node: GraphNode): void {
    this.selectNode(node);
    this.board?.focusNode(node.id);
  }
  frameMindMap(id: string): void { this.mindMapFocusRequest = { id }; }
  setMindMapLabelMode(mode: 'nearby' | 'always'): void {
    this.mindMapLabelMode = mode;
    try { localStorage.setItem('atf.mindMapLabelMode', mode); } catch { /* Le réglage reste actif pour la session. */ }
  }
  setMindMapPortraitSize(size: number): void {
    this.mindMapPortraitSize = normalizePortraitSize(size);
    try { localStorage.setItem(mindMapPortraitSizeKey, String(this.mindMapPortraitSize)); } catch { /* Le réglage reste actif pour la session. */ }
  }
  moveMindMapNode({ id, offset }: MindMapMove): void {
    this.mindMapOffsets = new Map(this.mindMapOffsets).set(id, offset);
    if (this.rememberMindMapPositions) this.saveMindMapOffsets();
  }
  setRememberMindMapPositions(remember: boolean): void {
    this.rememberMindMapPositions = remember;
    this.saveMindMapOffsets();
  }
  private saveMindMapOffsets(): void {
    try {
      if (this.rememberMindMapPositions) localStorage.setItem(mindMapOffsetsKey, JSON.stringify([...this.mindMapOffsets]));
      else localStorage.removeItem(mindMapOffsetsKey);
      this.mindMapStorageError = false;
    } catch { this.mindMapStorageError = true; }
  }
  setDefaultViewMode(mode: ViewMode): void {
    this.defaultViewMode = mode;
    try { localStorage.setItem('atf.defaultViewMode', mode); } catch { /* Le réglage reste actif pour la session. */ }
  }
  resetSettings(): void {
    this.mindMapLabelMode = 'nearby'; this.defaultViewMode = 'mind';
    this.mindMapPortraitSize = mindMapPortraitSizeRange.defaultValue;
    try {
      localStorage.removeItem('atf.mindMapLabelMode');
      localStorage.removeItem('atf.defaultViewMode');
      localStorage.removeItem(mindMapPortraitSizeKey);
    } catch { /* Le stockage peut être désactivé. */ }
    this.mindMapOffsets = new Map();
    this.setRememberMindMapPositions(false);
  }
  toggleCategory(category: NodeCategory): void {
    this.activeCategories.has(category) ? this.activeCategories.delete(category) : this.activeCategories.add(category);
    this.activeCategories = new Set(this.activeCategories);
    this.applyFilters();
  }
  applyFilters(): void { this.filters = { query: this.query, categories: [...this.activeCategories] }; }
  count(category: NodeCategory): number { return this.graph?.nodes.filter((node) => node.category === category).length ?? 0; }
  nodeLabel(id: string): string { return this.graph?.nodes.find((node) => node.id === id)?.label ?? id; }
  relatedEdges(id: string): GraphEdge[] {
    return (this.graph?.edges ?? [])
      .filter((edge) => relationParticipants(edge).includes(id))
      .sort((left, right) => this.relatedNodeLabel(left, id).localeCompare(this.relatedNodeLabel(right, id), 'fr'));
  }
  relatedNodeLabel(edge: GraphEdge, nodeId: string): string {
    return relationParticipants(edge).filter((id) => id !== nodeId).map((id) => this.nodeLabel(id)).join(' et ');
  }
}
