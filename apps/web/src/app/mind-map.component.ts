import { CommonModule } from '@angular/common';
import { AfterViewInit, Component, ElementRef, EventEmitter, Input, OnChanges, OnDestroy, Output, signal, SimpleChanges, ViewChild } from '@angular/core';
import { calculateMindMapLayout, relationSegments } from '@affichetonfa/board-core';
import { relationParticipants, type BoardFilters, type GraphEdge, type GraphNode, type InvestigationGraph, type NodeCategory } from '@affichetonfa/shared-types';
import {
  AdditiveBlending, Box3, BufferGeometry, CanvasTexture, Color, Float32BufferAttribute, FogExp2,
  LineBasicMaterial, LineSegments, MathUtils, PerspectiveCamera, Points, PointsMaterial, Raycaster, Scene,
  Sphere, SRGBColorSpace, TOUCH, Vector2, Vector3, WebGLRenderer,
} from 'three';
import { MapControls } from 'three/addons/controls/MapControls.js';
import { matchesNodeQuery } from './node-search';

const categoryColors: Record<NodeCategory, string> = {
  organization: '#d7675e', person: '#62a8ad', case: '#d0a254', event: '#9582ba', document: '#96a36a',
};
const categoryTextColors: Record<NodeCategory, string> = {
  organization: '#f2a39d', person: '#a9dadd', case: '#f1cf91', event: '#c6b6e4', document: '#c4ce9f',
};

const portraitHoldDelay = 150;
const portraitDragThreshold = 6;
const overviewFieldOfView = 48;
const portraitImageSize = 64;
const minimumOverviewSize = 44;
const portraitGap = 10;
const portraitEmphasis = 1.12;
const portraitPaddingX = 12;
const portraitPaddingY = 24;

export type MindMapOffset = readonly [number, number, number];
export interface MindMapMove { id: string; offset: MindMapOffset; }

interface DrawnRelation {
  edge: GraphEdge;
  participants: readonly string[];
  firstVertex: number;
  vertexCount: number;
}

interface PortraitPlacement {
  origin: Vector3;
  position: Vector3;
}

interface ProjectedPortrait {
  id: string;
  element: HTMLButtonElement;
  x: number;
  y: number;
  depth: number;
  diameter: number;
  spacingScale: number;
}

interface PortraitPress {
  id: string;
  element: HTMLButtonElement;
  startPosition: Vector3;
  timer?: number;
  dragging: boolean;
}

interface MapPress {
  pointerId: number;
  startX: number;
  startY: number;
  moved: boolean;
  portrait?: PortraitPress;
}

@Component({
  selector: 'atf-mind-map',
  standalone: true,
  imports: [CommonModule],
  template: `
    <div #host class="mind-host">
      <div #surface class="map-surface">
        <canvas #canvas tabindex="0" aria-label="Carte des relations. Utilisez les flèches pour déplacer la carte."></canvas>
        <div #nodeVisuals class="node-visuals" aria-label="Portraits du graphe"></div>
        <div #zoomLabels class="zoom-labels" aria-hidden="true"></div>
      </div>
      <div class="loading" *ngIf="!graph">Organisation du réseau…</div>
      <div class="map-footer">
        <p class="map-hint" *ngIf="!selectedNodeId && !selectedEdgeId">
          <span class="mouse-hint">Glisser la carte · molette pour zoomer</span>
          <span class="touch-hint">Glisser la carte · pincer pour zoomer</span>
          <span>Maintenir une bulle pour la déplacer</span>
        </p>
        <div class="map-tools" role="group" aria-label="Navigation de la carte">
          <button type="button" (click)="zoomBy(1.22)" aria-label="Zoomer" title="Zoomer">+</button>
          <button type="button" (click)="zoomBy(1 / 1.22)" aria-label="Dézoomer" title="Dézoomer">−</button>
          <button type="button" (click)="resetView()" title="Recentrer la carte et ajuster le zoom"
            [attr.aria-keyshortcuts]="focusedNode() && !selectedNodeId && !selectedEdgeId ? 'Escape' : null">Vue d’ensemble</button>
        </div>
      </div>
    </div>
  `,
  styles: [`
    :host,.mind-host{display:block;width:100%;height:100%;position:relative;overflow:hidden;background:#211238}
    .map-surface{position:absolute;inset:0;touch-action:none;user-select:none}
    canvas{display:block;width:100%;height:100%}
    canvas:focus-visible{outline:2px solid #ff78aa;outline-offset:-2px}
    .node-visuals{position:absolute;z-index:2;inset:0;overflow:hidden;pointer-events:none}
    .zoom-labels{position:absolute;z-index:3;inset:0;overflow:hidden;pointer-events:none}
    .loading{position:absolute;left:50%;top:50%;translate:-50% -50%;padding:.75rem 1rem;background:#1b102ee8;border:1px solid #ff4b9138;color:#f5dae5;font-size:12px}
    .map-footer{position:absolute;z-index:5;inset:auto 12px 12px;display:flex;flex-wrap:wrap;align-items:end;gap:6px 12px;pointer-events:none}
    .map-hint{margin:0;padding:5px 8px;background:#1b102ed9;color:#dbc1d5;font:11px/1.45 system-ui,sans-serif}
    .map-hint span{display:block}
    .map-hint .touch-hint{display:none}
    @media (pointer:coarse){.map-hint .mouse-hint{display:none}.map-hint .touch-hint{display:block}}
    .map-tools{margin-left:auto;display:flex;pointer-events:auto;background:#1b102ed9;border:1px solid #ff4b912e}
    .map-tools button{min-width:44px;height:44px;border:0;border-right:1px solid #ff4b9124;background:transparent;color:#c99bb4;font:600 12px ui-monospace,monospace;cursor:pointer}
    .map-tools button:not(:last-child){font-size:18px}
    .map-tools button:last-child{padding:0 14px;border-right:0}.map-tools button:hover{color:#fff;background:#ff4b9114}
    .map-tools button:focus-visible{outline:2px solid #ff78aa;outline-offset:-3px}
  `],
})
export class MindMapComponent implements AfterViewInit, OnChanges, OnDestroy {
  @ViewChild('host', { static: true }) host!: ElementRef<HTMLElement>;
  @ViewChild('surface', { static: true }) surface!: ElementRef<HTMLElement>;
  @ViewChild('canvas', { static: true }) canvas!: ElementRef<HTMLCanvasElement>;
  @ViewChild('nodeVisuals', { static: true }) nodeVisuals!: ElementRef<HTMLElement>;
  @ViewChild('zoomLabels', { static: true }) zoomLabels!: ElementRef<HTMLElement>;
  @Input() referenceViewport?: HTMLElement;
  @Input() graph?: InvestigationGraph;
  @Input() filters: BoardFilters = {};
  @Input() selectedNodeId?: string;
  @Input() selectedEdgeId?: string;
  @Input() focusRequest?: { id: string };
  @Input() labelMode: 'nearby' | 'always' = 'nearby';
  @Input() portraitScale = 1;
  @Input() positionOffsets: ReadonlyMap<string, MindMapOffset> = new Map();
  @Output() readonly nodeSelected = new EventEmitter<GraphNode | null>();
  @Output() readonly edgeSelected = new EventEmitter<GraphEdge | null>();
  @Output() readonly nodeMoved = new EventEmitter<MindMapMove>();
  readonly focusedNode = signal<GraphNode | null>(null);

  private readonly scene = new Scene();
  private readonly camera = new PerspectiveCamera(overviewFieldOfView, 1, .05, 2000);
  private readonly raycaster = new Raycaster();
  private readonly pointer = new Vector2();
  private renderer?: WebGLRenderer;
  private controls?: MapControls;
  private pointCloud?: Points<BufferGeometry, PointsMaterial>;
  private edgeLines?: LineSegments<BufferGeometry, LineBasicMaterial>;
  private resizeObserver?: ResizeObserver;
  private animationFrame = 0;
  private initialized = false;
  private layout?: Map<string, PortraitPlacement>;
  private pointIds: string[] = [];
  private drawnRelations: DrawnRelation[] = [];
  private nodePositions = new Map<string, Vector3>();
  private readonly gestureListeners = new AbortController();
  private readonly activePointers = new Set<number>();
  private mapPress?: MapPress;
  private defaultDistance = 14;
  private requestedFrame?: 'overview' | 'focus' | 'selection';
  private cameraTransition?: { from: Vector3; to: Vector3; targetFrom: Vector3; targetTo: Vector3; startedAt: number };
  private readonly nodeVisualElements = new Map<string, HTMLButtonElement>();
  private readonly zoomLabelElements = new Map<string, HTMLElement>();
  private readonly pointTexture = this.createPointTexture();

  ngAfterViewInit(): void {
    this.scene.background = new Color('#211238');
    this.renderer = new WebGLRenderer({ canvas: this.canvas.nativeElement, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2)); this.renderer.outputColorSpace = SRGBColorSpace;
    this.camera.position.set(7, 5, 12);
    const surface = this.surface.nativeElement;
    this.controls = new MapControls(this.camera, surface);
    this.controls.screenSpacePanning = true;
    this.controls.touches.TWO = TOUCH.DOLLY_PAN;
    this.controls.zoomToCursor = true;
    this.controls.cursorStyle = 'grab';
    this.controls.listenToKeyEvents(surface);
    this.controls.addEventListener('start', this.cancelFraming);
    this.raycaster.params.Line = { threshold: .3 };
    const options = { capture: true, signal: this.gestureListeners.signal };
    surface.addEventListener('pointerdown', this.onPointerDown, options);
    surface.addEventListener('pointermove', this.onPointerMove, options);
    surface.addEventListener('pointerup', this.onPointerUp, options);
    surface.addEventListener('pointercancel', this.onPointerCancel, options);
    surface.addEventListener('lostpointercapture', this.onPointerCancel, options);
    surface.addEventListener('keydown', this.onMapKeyDown, options);
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(this.host.nativeElement);
    if (this.referenceViewport) this.resizeObserver.observe(this.referenceViewport);
    this.resize(); this.initialized = true; this.rebuildGraph(); this.animate();
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['graph']) this.layout = undefined;
    const selection = changes['selectedNodeId'] && this.selectedNodeId;
    if (selection || (changes['selectedEdgeId'] && this.selectedEdgeId)) this.cancelFraming();
    if (selection && !this.nodePositions.has(selection)) this.focusedNode.set(null);
    const focus = changes['focusRequest'] && this.focusRequest;
    if (focus) this.focusedNode.set(this.graph?.nodes.find((node) => node.id === focus.id) ?? null);
    const resetPositions = changes['positionOffsets'] && !this.positionOffsets.size;
    const fitView = Boolean(changes['graph'] || resetPositions || (changes['filters'] && !selection));
    if (this.initialized && Object.keys(changes).some((key) => key !== 'portraitScale')) this.rebuildGraph(fitView);
    if ((fitView || focus) && this.focusedNode()) this.requestedFrame = 'focus';
    else if (selection) this.requestedFrame = 'selection';
  }

  ngOnDestroy(): void {
    this.initialized = false; cancelAnimationFrame(this.animationFrame); this.resizeObserver?.disconnect();
    this.gestureListeners.abort();
    this.clearGraph(); this.controls?.dispose(); this.renderer?.dispose(); this.pointTexture.dispose();
  }

  resetView(): void {
    this.focusedNode.set(null);
    this.rebuildGraph(false);
    this.requestedFrame = 'overview';
    this.nodeSelected.emit(null);
  }

  private frameFocusedPortraits(): void {
    if (!this.nodePositions.size || !this.controls) return;
    const positions = [...this.nodePositions.values()];
    const target = new Box3().setFromPoints(positions).getCenter(new Vector3());
    const direction = this.camera.position.clone().sub(this.controls.target).normalize();
    const currentDistance = this.camera.position.distanceTo(this.controls.target);
    const desiredDistance = Math.max(
      this.controls.minDistance * 1.5,
      Math.min(currentDistance, this.defaultDistance * .52),
      this.distanceToFit(positions, target, direction),
    );
    this.controls.maxDistance = Math.max(this.controls.maxDistance, desiredDistance);
    this.cameraTransition = {
      from: this.camera.position.clone(), to: target.clone().addScaledVector(direction, desiredDistance),
      targetFrom: this.controls.target.clone(), targetTo: target, startedAt: performance.now(),
    };
  }

  zoomBy(factor: number): void {
    if (!this.controls?.enableZoom) return;
    this.cancelFraming();
    const offset = this.camera.position.clone().sub(this.controls.target).multiplyScalar(1 / factor);
    const distance = Math.min(this.controls.maxDistance, Math.max(this.controls.minDistance, offset.length()));
    this.camera.position.copy(this.controls.target).add(offset.normalize().multiplyScalar(distance)); this.controls.update();
  }

  private rebuildGraph(fitView = true): void {
    const activePortraitId = this.nodeVisuals.nativeElement.contains(document.activeElement)
      ? document.activeElement?.getAttribute('data-node-id')
      : null;
    this.clearGraph(); const graph = this.graph; if (!graph || !this.renderer || !this.controls) return;
    const layout = this.layout ??= this.placePortraits(graph);
    const filteredNodes = graph.nodes.filter((node) => this.nodeVisible(node));
    const filteredIds = new Set(filteredNodes.map((node) => node.id));
    const filteredEdges = graph.edges.filter((edge) => this.edgeVisible(edge) && relationParticipants(edge).every((id) => filteredIds.has(id)));
    const focusedId = this.focusedNode()?.id;
    const hasFocus = focusedId !== undefined && filteredIds.has(focusedId);
    if (focusedId && !hasFocus) this.focusedNode.set(null);
    let visibleEdges = filteredEdges;
    const visibleIds = hasFocus ? new Set([focusedId]) : filteredIds;
    if (hasFocus) {
      const firstDegreeIds = new Set([focusedId]);
      for (const edge of filteredEdges) {
        const participants = relationParticipants(edge);
        if (participants.includes(focusedId)) participants.forEach((id) => firstDegreeIds.add(id));
      }

      visibleEdges = filteredEdges.filter((edge) => relationParticipants(edge).some((id) => firstDegreeIds.has(id)));
      for (const edge of visibleEdges) {
        relationParticipants(edge).forEach((id) => visibleIds.add(id));
      }
    }
    const visibleNodes = filteredNodes.filter((node) => visibleIds.has(node.id));
    const positions = new Map(filteredNodes.map(({ id }) => {
      const { origin, position } = layout.get(id)!;
      const offset = this.positionOffsets.get(id);
      return [id, offset ? origin.clone().add(new Vector3(...offset)) : position];
    }));
    this.nodePositions = new Map([...positions].filter(([id]) => visibleIds.has(id)));

    this.pointIds = visibleNodes.map(({ id }) => id);
    const pointPositions = this.pointIds.flatMap((id) => this.nodePositions.get(id)?.toArray() ?? [0, 0, 0]);
    const pointColors = visibleNodes.flatMap((node) => new Color(node.id === this.selectedNodeId ? '#efffff' : categoryColors[node.category]).toArray());
    const pointGeometry = new BufferGeometry(); pointGeometry.setAttribute('position', new Float32BufferAttribute(pointPositions, 3)); pointGeometry.setAttribute('color', new Float32BufferAttribute(pointColors, 3));
    const pointMaterial = new PointsMaterial({ size: 30, sizeAttenuation: false, map: this.pointTexture, alphaTest: .08, transparent: true, vertexColors: true, blending: AdditiveBlending, depthWrite: false });
    this.pointCloud = new Points(pointGeometry, pointMaterial); this.scene.add(this.pointCloud);

    const linePositions: number[] = []; const lineColors: number[] = [];
    for (const edge of visibleEdges) {
      const participants = relationParticipants(edge);
      const segments = relationSegments(participants.map((id) => this.nodePositions.get(id)));
      if (!segments.length) continue;
      this.drawnRelations.push({ edge, participants, firstVertex: linePositions.length / 3, vertexCount: segments.length * 2 });
      const color = new Color(edge.id === this.selectedEdgeId ? '#ff8aba' : '#f02f7d').toArray();
      for (const [start, end] of segments) {
        linePositions.push(...start.toArray(), ...end.toArray());
        lineColors.push(...color, ...color);
      }
    }
    const lineGeometry = new BufferGeometry(); lineGeometry.setAttribute('position', new Float32BufferAttribute(linePositions, 3)); lineGeometry.setAttribute('color', new Float32BufferAttribute(lineColors, 3));
    this.edgeLines = new LineSegments(lineGeometry, new LineBasicMaterial({ vertexColors: true, transparent: true, opacity: this.selectedEdgeId ? .86 : .6, depthWrite: false }));
    this.scene.add(this.edgeLines);
    this.createNodeVisuals(visibleNodes);
    // Keep the same starting camera when reopening a rearranged map.
    if (fitView) {
      const frame = filteredNodes.length === graph.nodes.length
        ? [...layout.values()].map(({ origin }) => origin)
        : [...positions.values()];
      this.fitCamera(frame);
    }
    this.updateNodeVisuals();
    if (activePortraitId) this.nodeVisualElements.get(activePortraitId)?.focus({ preventScroll: true });
  }

  private overviewPortraitSize(): number {
    const { clientWidth: width, clientHeight: height } = this.referenceViewport ?? this.host.nativeElement;
    return Math.round(MathUtils.clamp(Math.min(width / 7, height / 6), minimumOverviewSize, 68));
  }

  private fittedPortraitSize(): number {
    const distance = this.controls ? this.camera.position.distanceTo(this.controls.target) : this.defaultDistance;
    return this.overviewPortraitSize() * this.portraitScale * Math.min(1.16, this.defaultDistance / Math.max(.1, distance));
  }

  private distanceToFit(positions: Vector3[], target: Vector3, direction: Vector3, portraitScale = this.portraitScale): number {
    const { clientWidth: width, clientHeight: height } = this.host.nativeElement;
    const radius = this.overviewPortraitSize() * portraitScale / 2;
    const right = new Vector3().crossVectors(this.camera.up, direction).normalize();
    const up = new Vector3().crossVectors(direction, right);
    const halfField = Math.tan(this.camera.fov * Math.PI / 360);
    const halfHeight = halfField * Math.max(.2, 1 - 2 * (radius + portraitPaddingY) / Math.max(1, height));
    const halfWidth = halfField * this.camera.aspect * Math.max(.2, 1 - 2 * (radius + portraitPaddingX) / Math.max(1, width));
    const offset = new Vector3();
    let distance = 0;
    for (const position of positions) {
      offset.subVectors(position, target);
      distance = Math.max(distance, offset.dot(direction) + Math.max(Math.abs(offset.dot(right)) / halfWidth, Math.abs(offset.dot(up)) / halfHeight));
    }
    return distance;
  }

  private overviewFrame(positions: Vector3[], portraitScale = this.portraitScale): { centre: Vector3; distance: number } {
    const centre = new Box3().setFromPoints(positions).getCenter(new Vector3());
    const minimumDistance = 2.8 / Math.tan(this.camera.fov * Math.PI / 360);
    const distance = Math.max(minimumDistance, this.distanceToFit(positions, centre, new Vector3(0, 0, 1), portraitScale));
    return { centre, distance };
  }

  private fitCamera(values: Vector3[]): void {
    if (!values.length || !this.controls) return;
    this.cameraTransition = undefined;
    const { centre, distance } = this.overviewFrame(values);
    const radius = Math.max(2.8, new Box3().setFromPoints(values).getBoundingSphere(new Sphere()).radius);
    this.camera.near = Math.max(.02, distance / 500); this.camera.far = distance * 20; this.camera.updateProjectionMatrix();
    this.controls.minDistance = Math.max(.5, radius * .22); this.controls.maxDistance = distance * 8;
    this.defaultDistance = distance; this.scene.fog = new FogExp2('#211238', .055 / radius);
    this.camera.position.set(centre.x, centre.y, centre.z + distance); this.controls.target.copy(centre); this.controls.update();
    this.camera.updateMatrixWorld();
  }

  private placePortraits(graph: InvestigationGraph): Map<string, PortraitPlacement> {
    const layoutAspect = MathUtils.clamp(Math.round(this.camera.aspect * 4) / 4, .5, 3);
    const layout = calculateMindMapLayout(graph.nodes, graph.edges, layoutAspect);
    const depth = Math.max(2, Math.sqrt(graph.nodes.length) * .36);
    const origins = new Map([...layout].map(([id, { x, y }]) => [id, new Vector3(x * .02, -y * .02, (this.hash(id) / 0xffffffff - .5) * depth * 2)]));
    if (!origins.size) return new Map();

    const { centre, distance } = this.overviewFrame([...origins.values()], 1);
    const camera = this.camera.clone();
    camera.position.set(centre.x, centre.y, centre.z + distance);
    camera.lookAt(centre);
    camera.updateMatrixWorld();

    const width = Math.max(1, this.host.nativeElement.clientWidth);
    const height = Math.max(1, this.host.nativeElement.clientHeight);
    const size = this.overviewPortraitSize();
    const marginX = Math.min(width / 2, size / 2 + portraitPaddingX);
    const marginY = Math.min(height / 2, size / 2 + portraitPaddingY);
    const spacing = size + portraitGap;
    const projected = [...origins].map(([id, origin]) => {
      const position = origin.clone().project(camera);
      position.x = (position.x + 1) * width / 2;
      position.y = (position.y + 1) * height / 2;
      return { id, origin, position };
    });

    // Give neighbouring portraits room at the starting zoom without changing their saved anchors.
    for (let pass = 0; pass < 32; pass += 1) {
      let moved = false;
      for (const [index, { position }] of projected.entries()) {
        for (let otherIndex = index + 1; otherIndex < projected.length; otherIndex += 1) {
          const other = projected[otherIndex]!.position;
          const dx = other.x - position.x;
          const dy = other.y - position.y;
          const separation = Math.hypot(dx, dy);
          if (separation >= spacing - .1) continue;
          const shift = (spacing - separation) / 2;
          const shiftX = separation ? dx / separation * shift : shift;
          const shiftY = separation ? dy / separation * shift : 0;
          position.x = MathUtils.clamp(position.x - shiftX, marginX, width - marginX);
          position.y = MathUtils.clamp(position.y - shiftY, marginY, height - marginY);
          other.x = MathUtils.clamp(other.x + shiftX, marginX, width - marginX);
          other.y = MathUtils.clamp(other.y + shiftY, marginY, height - marginY);
          moved = true;
        }
      }
      if (!moved) break;
    }

    return new Map(projected.map(({ id, origin, position }) => {
      position.x = position.x / width * 2 - 1;
      position.y = position.y / height * 2 - 1;
      return [id, { origin, position: position.unproject(camera) }];
    }));
  }

  private clearGraph(): void {
    this.finishMapPress(false);
    if (this.pointCloud) { this.scene.remove(this.pointCloud); this.pointCloud.geometry.dispose(); this.pointCloud.material.dispose(); this.pointCloud = undefined; }
    if (this.edgeLines) { this.scene.remove(this.edgeLines); this.edgeLines.geometry.dispose(); this.edgeLines.material.dispose(); this.edgeLines = undefined; }
    this.pointIds = []; this.drawnRelations = []; this.nodePositions.clear(); this.clearZoomLabels(); this.clearNodeVisuals();
  }

  private resize(): void {
    const { clientWidth: width, clientHeight: height } = this.host.nativeElement;
    if (!this.renderer || !width || !height) return;
    const referenceHeight = this.referenceViewport?.clientHeight || height;
    const halfField = Math.tan(MathUtils.degToRad(overviewFieldOfView / 2));
    // Crop the field of view as the panel takes space, keeping the same pixel scale.
    this.camera.fov = MathUtils.radToDeg(2 * Math.atan(halfField * height / referenceHeight));
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height, false);
    this.updateNodeVisuals();
  }

  private revealSelectedPortrait(): void {
    const position = this.selectedNodeId && this.nodePositions.get(this.selectedNodeId);
    const { clientWidth: width, clientHeight: height } = this.host.nativeElement;
    if (!position || !this.controls || !width || !height) return;
    this.camera.updateMatrixWorld();
    const projected = position.clone().project(this.camera);
    if (projected.z < -1 || projected.z > 1) return;
    const margin = this.fittedPortraitSize() * portraitEmphasis / 2 + 6;
    const maxX = Math.max(0, 1 - 2 * margin / width);
    const maxY = Math.max(0, 1 - 2 * margin / height);
    const x = MathUtils.clamp(projected.x, -maxX, maxX);
    const y = MathUtils.clamp(projected.y, -maxY, maxY);
    if (x === projected.x && y === projected.y) return;
    const shift = position.clone().sub(projected.set(x, y, projected.z).unproject(this.camera));
    this.camera.position.add(shift);
    this.controls.target.add(shift);
    this.controls.update();
    this.camera.updateMatrixWorld();
  }

  private animate = (): void => {
    if (!this.initialized || !this.renderer) return;
    this.animationFrame = requestAnimationFrame(this.animate);
    const frame = this.requestedFrame;
    if (frame) {
      this.requestedFrame = undefined;
      this.resize();
      if (frame === 'overview') this.fitCamera([...this.nodePositions.values()]);
      else if (frame === 'focus') this.frameFocusedPortraits();
      else this.revealSelectedPortrait();
    }
    if (this.cameraTransition) { this.updateCameraTransition(); this.controls?.update(); }
    this.renderer.render(this.scene, this.camera);
    this.updateNodeVisuals();
  };

  private createNodeVisuals(nodes: GraphNode[]): void {
    for (const node of nodes) {
      const visual = document.createElement('button'); const color = categoryColors[node.category];
      const focused = node.id === this.focusedNode()?.id;
      visual.dataset['nodeId'] = node.id;
      visual.type = 'button';
      visual.title = node.label;
      visual.setAttribute('aria-label', 'Ouvrir la fiche de ' + node.label);
      visual.setAttribute('aria-description', 'Maintenez la bulle appuyée pour la déplacer.');
      visual.setAttribute('aria-pressed', String(node.id === this.selectedNodeId));
      visual.addEventListener('click', (event) => {
        if (event.detail === 0) this.nodeSelected.emit(node);
      });
      Object.assign(visual.style, {
        position: 'absolute', left: '0', top: '0', width: `${portraitImageSize}px`, height: `${portraitImageSize}px`, borderRadius: '50%', boxSizing: 'border-box',
        padding: '0', pointerEvents: 'auto', webkitTouchCallout: 'none',
        border: `3px solid ${color}`, background: node.category === 'organization' ? '#f5f2e9' : '#211238',
        boxShadow: focused ? `0 0 0 3px #ffe1ed, 0 0 24px ${color}` : `0 0 0 2px #211238, 0 0 20px ${color}a8`, overflow: 'hidden', willChange: 'transform',
      });
      const image = document.createElement('img'); image.alt = ''; image.draggable = false; image.decoding = 'async'; image.loading = 'eager';
      if (node.imageUrl) image.src = node.imageUrl;
      Object.assign(image.style, {
        display: node.imageUrl ? 'block' : 'none', width: '100%', height: '100%',
        objectFit: node.category === 'organization' ? 'contain' : 'cover', objectPosition: 'center',
      });
      const fallback = document.createElement('span');
      fallback.textContent = node.label.split(/\s+/).map((part) => part[0]).join('').slice(0, 2).toLocaleUpperCase('fr');
      Object.assign(fallback.style, {
        display: node.imageUrl ? 'none' : 'grid', width: '100%', height: '100%', placeItems: 'center',
        color: node.category === 'organization' ? '#80342f' : categoryTextColors[node.category],
        font: '700 15px ui-sans-serif,system-ui,sans-serif',
      });
      image.addEventListener('error', () => { image.style.display = 'none'; fallback.style.display = 'grid'; });
      visual.append(image, fallback); this.nodeVisuals.nativeElement.append(visual); this.nodeVisualElements.set(node.id, visual);
    }
  }

  private readonly onPointerDown = (event: PointerEvent): void => {
    this.activePointers.add(event.pointerId);
    this.surface.nativeElement.setPointerCapture(event.pointerId);
    if (this.activePointers.size > 1) {
      this.finishMapPress(false);
      return;
    }
    if (event.button !== 0 || !event.isPrimary) return;
    const press: MapPress = { pointerId: event.pointerId, startX: event.clientX, startY: event.clientY, moved: false };
    const element = (event.target as Element).closest<HTMLButtonElement>('[data-node-id]');
    const id = element?.dataset['nodeId'];
    const position = id ? this.nodePositions.get(id) : undefined;
    if (element && id && position) {
      const portrait: PortraitPress = { id, element, startPosition: position.clone(), dragging: false };
      press.portrait = portrait;
      if (!event.shiftKey && !event.ctrlKey && !event.metaKey) {
        portrait.timer = window.setTimeout(() => this.startPortraitDrag(portrait), portraitHoldDelay);
      }
    }
    this.mapPress = press;
  };

  private startPortraitDrag(portrait: PortraitPress): void {
    if (!this.controls || this.mapPress?.portrait !== portrait || this.mapPress.moved) return;
    portrait.dragging = true;
    portrait.element.style.outline = '2px solid #ffe1ed';
    this.cancelFraming();
    // Keep tracking touch positions so a second finger can switch directly to a pinch.
    this.controls.enablePan = this.controls.enableRotate = this.controls.enableZoom = false;
  }

  private readonly onPointerMove = (event: PointerEvent): void => {
    const press = this.mapPress;
    if (press?.pointerId !== event.pointerId) return;
    const dx = event.clientX - press.startX;
    const dy = event.clientY - press.startY;
    if (!press.moved) {
      if (Math.hypot(dx, dy) < portraitDragThreshold) {
        if (!press.portrait?.dragging) event.stopPropagation();
        return;
      }
      press.moved = true;
      window.clearTimeout(press.portrait?.timer);
    }
    if (press.portrait?.dragging) this.dragPortrait(press.portrait, dx, dy);
  };

  private dragPortrait(press: PortraitPress, dx: number, dy: number): void {
    const { width, height } = this.canvas.nativeElement.getBoundingClientRect();
    if (!width || !height) return;
    // Keep the original depth in the camera view so the portrait follows the pointer.
    const position = press.startPosition.clone().project(this.camera);
    const margin = this.fittedPortraitSize() / 2 + 6;
    const maxX = Math.max(0, 1 - 2 * margin / width);
    const maxY = Math.max(0, 1 - 2 * margin / height);
    position.x = MathUtils.clamp(position.x + 2 * dx / width, -maxX, maxX);
    position.y = MathUtils.clamp(position.y - 2 * dy / height, -maxY, maxY);
    this.movePortrait(press.id, position.unproject(this.camera));
  }

  private readonly onPointerUp = (event: PointerEvent): void => {
    this.activePointers.delete(event.pointerId);
    const press = this.mapPress;
    if (press?.pointerId !== event.pointerId) return;
    const tapped = !press.moved
      && Math.hypot(event.clientX - press.startX, event.clientY - press.startY) < portraitDragThreshold;
    this.finishMapPress(true);
    if (!tapped) return;
    if (press.portrait) {
      const node = this.graph?.nodes.find(({ id }) => id === press.portrait?.id);
      if (node) this.nodeSelected.emit(node);
    } else {
      this.selectAt(event);
    }
  };

  private readonly onPointerCancel = (event: PointerEvent): void => {
    this.activePointers.delete(event.pointerId);
    if (this.mapPress?.pointerId === event.pointerId) this.finishMapPress(false);
  };

  private finishMapPress(drop: boolean): void {
    const portrait = this.mapPress?.portrait;
    this.mapPress = undefined;
    if (!portrait) return;
    window.clearTimeout(portrait.timer);
    if (!portrait.dragging) return;
    portrait.element.style.outline = '';
    if (this.controls) this.controls.enablePan = this.controls.enableRotate = this.controls.enableZoom = true;
    if (!drop) {
      this.movePortrait(portrait.id, portrait.startPosition);
      return;
    }
    const position = this.nodePositions.get(portrait.id);
    const origin = this.layout?.get(portrait.id)?.origin;
    if (position && origin && !position.equals(portrait.startPosition)) {
      this.nodeMoved.emit({ id: portrait.id, offset: position.clone().sub(origin).toArray() });
    }
  }

  private movePortrait(id: string, position: Vector3): void {
    this.nodePositions.set(id, position);
    const points = this.pointCloud?.geometry;
    if (points) {
      const vertices = points.getAttribute('position');
      vertices.setXYZ(this.pointIds.indexOf(id), position.x, position.y, position.z);
      vertices.needsUpdate = true;
      points.computeBoundingSphere();
    }
    const lines = this.edgeLines?.geometry;
    if (lines) {
      const vertices = lines.getAttribute('position');
      for (const { participants, firstVertex } of this.drawnRelations) {
        if (!participants.includes(id)) continue;
        relationSegments(participants.map((participant) => this.nodePositions.get(participant))).forEach(([start, end], index) => {
          const vertex = firstVertex + index * 2;
          vertices.setXYZ(vertex, start.x, start.y, start.z);
          vertices.setXYZ(vertex + 1, end.x, end.y, end.z);
        });
      }
      vertices.needsUpdate = true;
      lines.computeBoundingSphere();
    }
  }

  private updateNodeVisuals(): void {
    const width = this.host.nativeElement.clientWidth; const height = this.host.nativeElement.clientHeight;
    const diameter = this.fittedPortraitSize();
    const focusedId = this.focusedNode()?.id;
    const portrait = this.mapPress?.portrait;
    const draggedId = portrait?.dragging ? portrait.id : undefined;
    const portraits: ProjectedPortrait[] = [];
    for (const [id, element] of this.nodeVisualElements) {
      const worldPosition = this.nodePositions.get(id); if (!worldPosition) { element.style.display = 'none'; continue; }
      const projected = worldPosition.clone().project(this.camera);
      const visible = projected.z >= -1 && projected.z <= 1 && Math.abs(projected.x) <= 1.08 && Math.abs(projected.y) <= 1.08;
      element.style.display = visible ? 'block' : 'none'; if (!visible) continue;
      portraits.push({
        id, element, x: (projected.x + 1) * width / 2, y: (1 - projected.y) * height / 2, depth: projected.z,
        diameter: id === this.selectedNodeId || id === focusedId ? diameter * portraitEmphasis : diameter,
        spacingScale: 1,
      });
    }

    this.limitPortraitOverlap(portraits, diameter, draggedId);
    for (const portrait of portraits) {
      const { id, element, x, y, depth } = portrait;
      portrait.diameter *= portrait.spacingScale;
      element.style.transform = `translate3d(${x}px,${y}px,0) translate(-50%,-50%) scale(${portrait.diameter / portraitImageSize})`;
      element.style.zIndex = id === draggedId ? '1002' : id === focusedId ? '1001' : `${Math.round(1000 - (depth + 1) * 500)}`;
    }
    if (this.pointCloud) this.pointCloud.material.size = Math.min(30, diameter);
    this.updateZoomLabels(portraits);
  }

  private limitPortraitOverlap(portraits: ProjectedPortrait[], diameter: number, draggedId?: string): void {
    const gap = diameter * .08;
    const maxSpacing = diameter * portraitEmphasis + gap;
    const neighbours = portraits.filter(({ id }) => id !== draggedId).sort((left, right) => left.x - right.x);
    for (const [index, first] of neighbours.entries()) {
      for (let secondIndex = index + 1; secondIndex < neighbours.length; secondIndex += 1) {
        const second = neighbours[secondIndex]!;
        const dx = second.x - first.x;
        if (dx >= maxSpacing) break;
        const radii = (first.diameter + second.diameter) / 2;
        const dy = second.y - first.y;
        if (Math.abs(dy) >= radii + gap) continue;
        const scale = MathUtils.clamp((Math.hypot(dx, dy) - gap) / radii, .55, 1);
        first.spacingScale = Math.min(first.spacingScale, scale);
        second.spacingScale = Math.min(second.spacingScale, scale);
      }
    }
  }

  private clearNodeVisuals(): void { for (const element of this.nodeVisualElements.values()) element.remove(); this.nodeVisualElements.clear(); }

  private updateCameraTransition(): void {
    const transition = this.cameraTransition; if (!transition || !this.controls) return;
    const progress = Math.min(1, (performance.now() - transition.startedAt) / 520); const eased = 1 - (1 - progress) ** 3;
    this.camera.position.lerpVectors(transition.from, transition.to, eased); this.controls.target.lerpVectors(transition.targetFrom, transition.targetTo, eased);
    if (progress === 1) this.cameraTransition = undefined;
  }

  private updateZoomLabels(portraits: ProjectedPortrait[]): void {
    if (!this.controls || !this.renderer) { this.clearZoomLabels(); return; }
    const compact = this.host.nativeElement.clientHeight < 420;
    const focusedId = this.focusedNode()?.id;
    const zoomedIn = this.camera.position.distanceTo(this.controls.target) <= this.defaultDistance * (compact ? .44 : .62);
    const showLabels = this.labelMode === 'always' || zoomedIn;
    if (!showLabels && !focusedId) { this.clearZoomLabels(); return; }
    const candidates = portraits.filter(({ id }) => showLabels || id === focusedId).sort((left, right) => left.depth - right.depth);
    const projected = this.labelMode === 'always' ? candidates : candidates.slice(0, 60);
    const visible = new Set(projected.map(({ id }) => id));
    for (const { id, x, y, diameter } of projected) {
      let element = this.zoomLabelElements.get(id);
      if (!element) {
        const node = this.graph?.nodes.find((item) => item.id === id); element = document.createElement('span'); element.textContent = node?.label ?? id;
        Object.assign(element.style, {
          position: 'absolute', left: '0', top: '0', color: node ? categoryTextColors[node.category] : '#ffe1ed',
          font: '600 11px ui-sans-serif,system-ui,sans-serif', background: '#1b102ee8', padding: '2px 4px',
          borderRadius: '3px', whiteSpace: 'nowrap', willChange: 'transform',
        });
        this.zoomLabels.nativeElement.append(element); element.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 180, easing: 'ease-out' }); this.zoomLabelElements.set(id, element);
      }
      const labelOffset = diameter / 2 + 6;
      element.style.transform = `translate3d(${x}px,${y}px,0) translate(-50%,${labelOffset}px)`;
    }
    for (const [id, element] of this.zoomLabelElements) if (!visible.has(id)) { element.remove(); this.zoomLabelElements.delete(id); }
  }

  private clearZoomLabels(): void { for (const element of this.zoomLabelElements.values()) element.remove(); this.zoomLabelElements.clear(); }

  private pick(event: PointerEvent, object: LineSegments): ReturnType<Raycaster['intersectObject']>[number] | undefined {
    const bounds = this.canvas.nativeElement.getBoundingClientRect(); this.pointer.set((event.clientX - bounds.left) / bounds.width * 2 - 1, -((event.clientY - bounds.top) / bounds.height) * 2 + 1);
    this.raycaster.setFromCamera(this.pointer, this.camera); return this.raycaster.intersectObject(object, false)[0];
  }

  private readonly cancelFraming = (): void => {
    this.requestedFrame = undefined;
    this.cameraTransition = undefined;
  };
  private readonly onMapKeyDown = (event: KeyboardEvent): void => {
    if (event.key.startsWith('Arrow')) this.cancelFraming();
  };
  private selectAt(event: PointerEvent): void {
    if (this.edgeLines) {
      const vertex = this.pick(event, this.edgeLines)?.index;
      const relation = vertex === undefined ? undefined : this.drawnRelations.find(({ firstVertex, vertexCount }) => vertex >= firstVertex && vertex < firstVertex + vertexCount);
      if (relation) { this.edgeSelected.emit(relation.edge); return; }
    }
    this.nodeSelected.emit(null); this.edgeSelected.emit(null);
  }

  private nodeVisible(node: GraphNode): boolean {
    const categories = this.filters.categories ?? []; const query = this.filters.query?.trim().toLocaleLowerCase('fr') ?? '';
    return (!categories.length || categories.includes(node.category)) && matchesNodeQuery(node, query);
  }
  private edgeVisible(edge: GraphEdge): boolean {
    const types = this.filters.relationTypes ?? []; const statuses = this.filters.documentaryStatuses ?? [];
    return (!types.length || types.includes(edge.type)) && (!statuses.length || (edge.documentaryStatus !== undefined && statuses.includes(edge.documentaryStatus)));
  }
  private hash(value: string): number { let result = 2166136261; for (const character of value) { result ^= character.charCodeAt(0); result = Math.imul(result, 16777619); } return result >>> 0; }
  private createPointTexture(): CanvasTexture {
    const canvas = document.createElement('canvas'); canvas.width = 64; canvas.height = 64; const context = canvas.getContext('2d');
    if (context) { const gradient = context.createRadialGradient(32, 32, 0, 32, 32, 32); gradient.addColorStop(0, '#fff'); gradient.addColorStop(.22, '#fff'); gradient.addColorStop(.48, '#ffffffcc'); gradient.addColorStop(1, '#ffffff00'); context.fillStyle = gradient; context.fillRect(0, 0, 64, 64); }
    return new CanvasTexture(canvas);
  }
}
