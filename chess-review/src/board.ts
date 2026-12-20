// Tabuleiro interativo (cm-chessboard + chess.js) com sons e marcações.
import { Chess, type Square } from "chess.js";
import { Chessboard, COLOR, INPUT_EVENT_TYPE, BORDER_TYPE } from "cm-chessboard/src/Chessboard.js";
import { Markers } from "cm-chessboard/src/extensions/markers/Markers.js";
import { Arrows, ARROW_TYPE } from "cm-chessboard/src/extensions/arrows/Arrows.js";
import { PromotionDialog, PROMOTION_DIALOG_RESULT_TYPE } from "cm-chessboard/src/extensions/promotion-dialog/PromotionDialog.js";
import "cm-chessboard/assets/chessboard.css";
import "cm-chessboard/assets/extensions/markers/markers.css";
import "cm-chessboard/assets/extensions/arrows/arrows.css";
import "cm-chessboard/assets/extensions/promotion-dialog/promotion-dialog.css";
import { playMoveSound } from "./sound";
import { settings } from "./storage";

export const MARK = {
  last: { class: "marker-last", slice: "markerSquare" },
  hint: { class: "marker-hint", slice: "markerSquare" },
  wrong: { class: "marker-wrong", slice: "markerSquare" },
  good: { class: "marker-good", slice: "markerSquare" },
  dot: { class: "marker-dot", slice: "markerDot" },
};
export const ARROW = ARROW_TYPE;

const THEMES: Record<string, string> = { green: "green", brown: "default", blue: "blue" };

export type MoveHandler = (uci: string, san: string) => void;

export class Board {
  readonly cb: any;
  chess: Chess;
  private handler: MoveHandler | null = null;

  constructor(el: HTMLElement, fen?: string, orientation: "w" | "b" = "w") {
    this.chess = new Chess(fen);
    this.cb = new Chessboard(el, {
      position: this.chess.fen(),
      orientation,
      assetsUrl: new URL("cm-chessboard/", document.baseURI).href,
      style: {
        cssClass: THEMES[settings().boardTheme] ?? "green",
        borderType: BORDER_TYPE.none,
        pieces: { file: "pieces/staunty.svg" },
        animationDuration: 220,
      },
      extensions: [{ class: Markers, props: { autoMarkers: null } }, { class: Arrows }, { class: PromotionDialog }],
    });
  }

  get fen() {
    return this.chess.fen();
  }
  get turn() {
    return this.chess.turn();
  }

  async setPosition(fen: string, orientation?: "w" | "b", animated = false) {
    if (this.cb.isMoveInputEnabled()) this.disableInput();
    this.chess = new Chess(fen);
    this.clear();
    if (orientation && this.cb.getOrientation() !== orientation) await this.cb.setOrientation(orientation);
    await this.cb.setPosition(fen, animated);
  }

  clear() {
    this.cb.removeMarkers();
    this.cb.removeArrows();
  }

  mark(square: string, type: { class: string; slice: string }) {
    this.cb.addMarker(type, square);
  }
  unmark(type?: { class: string; slice: string }) {
    this.cb.removeMarkers(type);
  }
  arrow(uci: string, type = ARROW_TYPE.success) {
    this.cb.addArrow(type, uci.slice(0, 2), uci.slice(2, 4));
  }
  removeArrows() {
    this.cb.removeArrows();
  }

  private highlightLast(from: string, to: string) {
    this.cb.removeMarkers(MARK.last);
    this.cb.addMarker(MARK.last, from);
    this.cb.addMarker(MARK.last, to);
  }

  /** Joga um lance (UCI) com animação e som. Retorna o SAN. */
  async playMove(uci: string, animated = true): Promise<string> {
    const mv = this.chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] ?? "q" });
    playMoveSound(mv.san);
    this.cb.removeArrows();
    this.cb.removeMarkers(MARK.hint);
    if (animated) await this.cb.movePiece(mv.from, mv.to, true);
    await this.cb.setPosition(this.chess.fen(), false); // roque, en passant, promoção
    this.highlightLast(mv.from, mv.to);
    return mv.san;
  }

  /** Desfaz o último lance com animação. */
  async undo() {
    const mv = this.chess.undo();
    if (!mv) return;
    this.cb.removeMarkers();
    this.cb.removeArrows();
    await this.cb.setPosition(this.chess.fen(), true);
  }

  enableInput(handler: MoveHandler) {
    this.handler = handler;
    const color = this.chess.turn() === "w" ? COLOR.white : COLOR.black;
    if (this.cb.isMoveInputEnabled()) this.cb.disableMoveInput();
    this.cb.enableMoveInput((e: any) => this.onInput(e), color);
  }

  disableInput() {
    this.handler = null;
    this.cb.disableMoveInput();
    this.cb.removeMarkers(MARK.dot);
  }

  private commit(from: string, to: string, promotion?: string) {
    let mv;
    try {
      mv = this.chess.move({ from, to, promotion });
    } catch {
      return false;
    }
    playMoveSound(mv.san);
    const uci = mv.from + mv.to + (mv.promotion ?? "");
    const san = mv.san;
    const h = this.handler;
    // espera o cm-chessboard terminar a animação de entrada e sincroniza (roque etc.)
    Promise.resolve(this.cb.state?.moveInputProcess)
      .catch(() => undefined)
      .then(() => this.cb.setPosition(this.chess.fen(), false))
      .then(() => {
        this.highlightLast(mv.from, mv.to);
        h?.(uci, san);
      });
    return true;
  }

  private onInput(e: any) {
    switch (e.type) {
      case INPUT_EVENT_TYPE.moveInputStarted: {
        this.cb.removeMarkers(MARK.dot);
        const moves = this.chess.moves({ square: e.squareFrom as Square, verbose: true });
        for (const m of moves) this.cb.addMarker(MARK.dot, m.to);
        return moves.length > 0;
      }
      case INPUT_EVENT_TYPE.validateMoveInput: {
        this.cb.removeMarkers(MARK.dot);
        const legal = this.chess.moves({ square: e.squareFrom as Square, verbose: true }).filter((m) => m.to === e.squareTo);
        if (legal.length === 0) return false;
        if (legal.some((m) => m.promotion)) {
          const color = this.chess.turn() === "w" ? COLOR.white : COLOR.black;
          this.cb.showPromotionDialog(e.squareTo, color, (r: any) => {
            if (r.type === PROMOTION_DIALOG_RESULT_TYPE.pieceSelected) {
              this.commit(e.squareFrom, e.squareTo, r.piece.charAt(1));
            } else {
              void this.cb.setPosition(this.chess.fen(), true);
            }
          });
          return true;
        }
        return this.commit(e.squareFrom, e.squareTo);
      }
      case INPUT_EVENT_TYPE.moveInputCanceled:
        this.cb.removeMarkers(MARK.dot);
        return;
      case INPUT_EVENT_TYPE.moveInputFinished:
        if (e.legalMove) this.cb.disableMoveInput();
        return;
    }
  }

  destroy() {
    this.cb.destroy();
  }
}
