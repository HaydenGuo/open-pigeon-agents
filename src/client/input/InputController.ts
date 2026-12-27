import type { EquippableWeaponId, WeaponId } from "../../shared/types.js";

export interface InputState {
  moveX: number;
  moveZ: number;
  sprint: boolean;
  yaw: number;
  pitch: number;
  fire: boolean;
  peck: boolean;
  hop: boolean;
  weapon: WeaponId;
  binoculars: boolean;
  autoBlend: boolean;
}

export class InputController {
  readonly isTouchDevice: boolean;

  yaw = 0;
  pitch = -0.14;
  weapon: WeaponId = "none";
  lastWeapon: EquippableWeaponId = "revolver";
  binoculars = false;
  autoBlend = false;

  // Desktop states
  private keys = new Set<string>();
  private mouseDown = false;
  private pointerLocked = false;
  private mouseDragging = false;
  private dragButton = -1;
  private dragLastX = 0;
  private dragLastY = 0;
  private dragMovedDist = 0;
  showTouchOverride: boolean | null = null;

  // Touch states
  touchMoveX = 0;
  touchMoveZ = 0;
  touchSprinting = false;
  private touchFire = false;
  private touchPeck = false;
  private touchHopQueued = false;
  private keyHopQueued = false;

  private joyPointerId: number | null = null;
  private joyStartX = 0;
  private joyStartY = 0;
  private lookPointerId: number | null = null;
  private lookLastX = 0;
  private lookLastY = 0;

  onWeaponChanged?: (w: WeaponId) => void;
  onBinocularsChanged?: (on: boolean) => void;
  onAutoBlendChanged?: (on: boolean) => void;
  onPauseRequested?: () => void;
  onJoystickUpdate?: (dx: number, dy: number, sprinting: boolean, active: boolean) => void;
  onFirstInteract?: () => void;

  private active = false;
  private canvas: HTMLCanvasElement;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.isTouchDevice =
      typeof window !== "undefined" &&
      (window.matchMedia?.("(pointer: coarse)").matches ||
        (navigator.maxTouchPoints > 0 && window.innerWidth <= 1024));

    this.bindDesktopEvents();
  }

  get showTouchControls(): boolean {
    return this.showTouchOverride ?? this.isTouchDevice;
  }

  clearTransientInputs(): void {
    this.keys.clear();
    this.mouseDown = false;
    this.mouseDragging = false;
    this.dragButton = -1;
    this.touchFire = false;
    this.touchPeck = false;
    this.touchMoveX = 0;
    this.touchMoveZ = 0;
    this.touchSprinting = false;
    this.joyPointerId = null;
    this.lookPointerId = null;
    this.touchHopQueued = false;
    this.keyHopQueued = false;
    this.onJoystickUpdate?.(0, 0, false, false);
  }

  setActive(active: boolean): void {
    this.active = active;
    if (!active) {
      this.clearTransientInputs();
      if (document.pointerLockElement === this.canvas) {
        document.exitPointerLock?.();
      }
    }
  }

  setWeapon(w: WeaponId): void {
    if (this.weapon === w) return;
    this.weapon = w;
    if (w !== "none") {
      this.lastWeapon = w;
      if (this.binoculars) {
        this.binoculars = false;
        this.onBinocularsChanged?.(false);
      }
      if (this.autoBlend) {
        this.autoBlend = false;
        this.onAutoBlendChanged?.(false);
      }
    }
    this.onWeaponChanged?.(w);
  }

  toggleBinoculars(): void {
    const next = !this.binoculars;
    this.binoculars = next;
    if (next && this.weapon !== "none") {
      this.weapon = "none";
      this.onWeaponChanged?.("none");
    }
    this.onBinocularsChanged?.(next);
  }

  toggleAutoBlend(): void {
    const next = !this.autoBlend;
    this.autoBlend = next;
    if (next && this.weapon !== "none") {
      this.weapon = "none";
      this.onWeaponChanged?.("none");
    }
    this.onAutoBlendChanged?.(next);
  }

  setTouchFire(down: boolean): void {
    this.onFirstInteract?.();
    if (down && this.weapon === "none") {
      this.setWeapon(this.lastWeapon);
    }
    this.touchFire = down;
  }

  setTouchPeck(down: boolean): void {
    this.onFirstInteract?.();
    this.touchPeck = down;
  }

  triggerHop(): void {
    this.onFirstInteract?.();
    this.touchHopQueued = true;
  }

  attachTouchZones(joyZone: HTMLElement, lookZone: HTMLElement): void {
    joyZone.addEventListener("pointerdown", (e) => {
      if (!this.active || this.joyPointerId !== null) return;
      e.preventDefault();
      this.onFirstInteract?.();
      this.joyPointerId = e.pointerId;
      this.joyStartX = e.clientX;
      this.joyStartY = e.clientY;
      joyZone.setPointerCapture?.(e.pointerId);
      this.onJoystickUpdate?.(0, 0, false, true);
    });

    joyZone.addEventListener("pointermove", (e) => {
      if (e.pointerId !== this.joyPointerId) return;
      e.preventDefault();
      const maxR = 54;
      const rawDx = e.clientX - this.joyStartX;
      const rawDy = e.clientY - this.joyStartY;
      const dist = Math.hypot(rawDx, rawDy);
      const clamped = Math.min(maxR, dist);
      const nx = dist > 0.01 ? (rawDx / dist) * (clamped / maxR) : 0;
      const ny = dist > 0.01 ? (rawDy / dist) * (clamped / maxR) : 0;
      this.touchMoveX = nx;
      this.touchMoveZ = -ny;
      this.touchSprinting = dist / maxR > 0.78;
      if (dist > 10 && this.autoBlend) {
        this.autoBlend = false;
        this.onAutoBlendChanged?.(false);
      }
      this.onJoystickUpdate?.(nx * maxR, ny * maxR, this.touchSprinting, true);
    });

    const endJoy = (e: PointerEvent) => {
      if (e.pointerId !== this.joyPointerId) return;
      this.joyPointerId = null;
      this.touchMoveX = 0;
      this.touchMoveZ = 0;
      this.touchSprinting = false;
      this.onJoystickUpdate?.(0, 0, false, false);
    };
    joyZone.addEventListener("pointerup", endJoy);
    joyZone.addEventListener("pointercancel", endJoy);

    lookZone.addEventListener("pointerdown", (e) => {
      if (!this.active || this.lookPointerId !== null) return;
      e.preventDefault();
      this.onFirstInteract?.();
      this.lookPointerId = e.pointerId;
      this.lookLastX = e.clientX;
      this.lookLastY = e.clientY;
      lookZone.setPointerCapture?.(e.pointerId);
    });

    lookZone.addEventListener("pointermove", (e) => {
      if (e.pointerId !== this.lookPointerId) return;
      e.preventDefault();
      const dx = e.clientX - this.lookLastX;
      const dy = e.clientY - this.lookLastY;
      this.lookLastX = e.clientX;
      this.lookLastY = e.clientY;
      const sens = this.binoculars ? 0.0022 : 0.0062;
      this.yaw -= dx * sens;
      this.pitch = Math.max(-0.95, Math.min(0.85, this.pitch - dy * sens));
    });

    const endLook = (e: PointerEvent) => {
      if (e.pointerId !== this.lookPointerId) return;
      this.lookPointerId = null;
    };
    lookZone.addEventListener("pointerup", endLook);
    lookZone.addEventListener("pointercancel", endLook);
  }

  private bindDesktopEvents(): void {
    document.addEventListener("pointerlockchange", () => {
      this.pointerLocked = document.pointerLockElement === this.canvas;
    });

    this.canvas.addEventListener("mousedown", (e) => {
      if (!this.active) return;
      this.onFirstInteract?.();
      this.dragButton = e.button;
      this.dragLastX = e.clientX;
      this.dragLastY = e.clientY;
      this.dragMovedDist = 0;

      if (!this.pointerLocked && !this.isTouchDevice) {
        try {
          const ret = this.canvas.requestPointerLock?.() as unknown as Promise<void> | undefined;
          if (ret && typeof ret.catch === "function") ret.catch(() => {});
        } catch {
          // Ignore pointer lock rejections in embedded webviews
        }
      }

      if (e.button === 0) {
        if (this.pointerLocked) {
          if (this.weapon === "none") this.setWeapon(this.lastWeapon);
          this.mouseDown = true;
        } else {
          // Without pointer lock: enable drag-to-look, and only fire on click if already armed
          this.mouseDragging = true;
          if (this.weapon !== "none") {
            this.mouseDown = true;
          }
        }
      } else if (e.button === 2) {
        if (this.pointerLocked) {
          this.toggleBinoculars();
        } else {
          this.mouseDragging = true;
        }
      }
    });

    window.addEventListener("mouseup", (e) => {
      if (e.button === 0) {
        this.mouseDown = false;
      }
      if (
        e.button === 2 &&
        !this.pointerLocked &&
        this.mouseDragging &&
        this.dragButton === 2 &&
        this.dragMovedDist < 5
      ) {
        this.toggleBinoculars();
      }
      if (e.button === this.dragButton) {
        this.mouseDragging = false;
        this.dragButton = -1;
      }
    });

    this.canvas.addEventListener("contextmenu", (e) => {
      if (this.active) e.preventDefault();
    });

    window.addEventListener("mousemove", (e) => {
      if (!this.active) return;
      if (this.pointerLocked) {
        const sens = this.binoculars ? 0.00095 : 0.0026;
        this.yaw -= e.movementX * sens;
        this.pitch = Math.max(
          -0.95,
          Math.min(0.85, this.pitch - e.movementY * sens)
        );
      } else if (this.mouseDragging) {
        const dx = e.clientX - this.dragLastX;
        const dy = e.clientY - this.dragLastY;
        this.dragLastX = e.clientX;
        this.dragLastY = e.clientY;
        this.dragMovedDist += Math.hypot(dx, dy);
        if (this.dragMovedDist >= 5 && this.dragButton === 0 && this.weapon !== "none") {
          // Pure camera drag shouldn't keep firing accidentally
          this.mouseDown = false;
        }
        const sens = this.binoculars ? 0.0018 : 0.0046;
        this.yaw -= dx * sens;
        this.pitch = Math.max(-0.95, Math.min(0.85, this.pitch - dy * sens));
      }
    });

    window.addEventListener("keydown", (e) => {
      if (!this.active) return;
      const code = e.code;
      if (
        ["Space", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(code)
      ) {
        e.preventDefault();
      }
      this.onFirstInteract?.();
      this.keys.add(code);

      if (code === "Space") this.keyHopQueued = true;
      else if (code === "KeyQ") this.toggleAutoBlend();
      else if (code === "KeyR" || code === "KeyH" || code === "Digit0")
        this.setWeapon("none");
      else if (code === "Digit1") this.setWeapon("revolver");
      else if (code === "Digit2") this.setWeapon("shotgun");
      else if (code === "Digit3") this.setWeapon("smg");
      else if (code === "Digit4") this.setWeapon("bazooka");
      else if (code === "KeyB") this.toggleBinoculars();
      else if (code === "Escape") this.onPauseRequested?.();
    });

    window.addEventListener("keyup", (e) => {
      this.keys.delete(e.code);
    });

    window.addEventListener("blur", () => {
      this.clearTransientInputs();
    });

    document.addEventListener("visibilitychange", () => {
      if (document.hidden) this.clearTransientInputs();
    });
  }

  sample(): InputState {
    let moveX = this.touchMoveX;
    let moveZ = this.touchMoveZ;

    if (this.keys.has("KeyW") || this.keys.has("ArrowUp")) moveZ += 1;
    if (this.keys.has("KeyS") || this.keys.has("ArrowDown")) moveZ -= 1;
    if (this.keys.has("KeyD") || this.keys.has("ArrowRight")) moveX += 1;
    if (this.keys.has("KeyA") || this.keys.has("ArrowLeft")) moveX -= 1;

    const mag = Math.hypot(moveX, moveZ);
    if (mag > 1) {
      moveX /= mag;
      moveZ /= mag;
    }

    if (mag > 0.2 && this.autoBlend) {
      this.autoBlend = false;
      this.onAutoBlendChanged?.(false);
    }

    const sprint =
      this.touchSprinting ||
      this.keys.has("ShiftLeft") ||
      this.keys.has("ShiftRight");

    const hop = this.touchHopQueued || this.keyHopQueued;
    this.touchHopQueued = false;
    this.keyHopQueued = false;

    return {
      moveX,
      moveZ,
      sprint,
      yaw: this.yaw,
      pitch: this.pitch,
      fire: this.mouseDown || this.touchFire,
      peck: this.keys.has("KeyE") || this.touchPeck,
      hop,
      weapon: this.weapon,
      binoculars: this.binoculars,
      autoBlend: this.autoBlend,
    };
  }
}
