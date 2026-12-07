// Pure builder for the setup HUD's unit panel (upgrade offer, owned upgrades, XP bar).
// No DOM, no Three.js: the app passes the active player's state and draft.
import { ECONOMY } from '../data/economy';
import type { EconomyTuning } from '../data/economy';
import { canonicalUpgrades, buyBlock, rankOf, upgradeById } from '../game/upgrades';
import { displayName, nextLevelXp } from '../game/progression';
import { deploymentCost, draftUnits, purchasePrice, upgradeSpent } from '../game/rules';
import type { PlayerState, SetupDraft } from '../game/types';
import { romanRank } from '../ui/setup-hud';
import type { UnitPanelModel, UpgradeCardModel } from '../ui/setup-hud';

/**
 * Panel model for unit `unitId` (a garage unit, discarded excluded, or a recruit of this draft), or
 * null if the player has no such unit. Supply left for the 'poor' state is computed here as
 * player.supply - deployment cost of the placed units - upgradeSpent (the same as DraftBudget.supplyLeft).
 */
export function buildUnitPanel(player: PlayerState, draft: SetupDraft, unitId: number, econ: EconomyTuning = ECONOMY): UnitPanelModel | null {
  const units = draftUnits(player, draft);
  const shown = units.find((u) => u.id === unitId);
  if (!shown) return null;
  const rec = player.garage.find((u) => u.id === unitId) ?? draft.recruits.find((u) => u.id === unitId);
  if (!rec) return null;

  let deploySpent = 0;
  for (const p of draft.placements) {
    const u = units.find((r) => r.id === p.unitId);
    if (u) deploySpent += deploymentCost(u, econ);
  }
  const supplyLeft = player.supply - deploySpent - upgradeSpent(player, draft);

  const purchase = draft.purchases.find((p) => p.unitId === unitId);
  const owned = canonicalUpgrades(shown.upgrades).flatMap((ref) => {
    const def = upgradeById(ref.id);
    if (!def) return [];
    return [{ name: def.prices.length > 1 ? `${def.name} ${romanRank(ref.stacks)}` : def.name, text: def.text, tier: def.tier }];
  });

  const offer: UpgradeCardModel[] = [];
  for (const id of rec.offer?.ids ?? []) {
    const def = upgradeById(id);
    const price = purchasePrice(player, unitId, id);
    if (!def || price === null) continue;
    let state: UpgradeCardModel['state'];
    let reason = '';
    if (purchase) {
      state = purchase.upgradeId === id ? 'bought' : 'locked';
    } else if (buyBlock(rec.kind, rec.level, rec.upgrades, id) !== null) {
      state = 'blocked';
      const culprit = rec.upgrades.find((o) => {
        if (o.id === id) return false;
        if ((def.effect.excludes ?? []).includes(o.id)) return true;
        return (upgradeById(o.id)?.effect.excludes ?? []).includes(id);
      });
      const culpritDef = culprit ? upgradeById(culprit.id) : undefined;
      reason = culpritDef ? `Can’t combine with ${culpritDef.name}` : 'Not allowed';
    } else if (price > supplyLeft) {
      state = 'poor';
      reason = `Need ${price} supply`;
    } else {
      state = 'buy';
    }
    offer.push({ id, name: def.name, text: def.text, tier: def.tier, rank: rankOf(rec.upgrades, id) + 1, maxRank: def.prices.length, price, state, reason });
  }

  const maxLevel = econ.levelXp.length;
  const next = nextLevelXp(shown.level, econ);
  let hint: string;
  if (purchase) hint = 'Paid when the battle starts. Undo to choose another.';
  else if (rec.offer) hint = 'Buy one now or save it for a later round.';
  else if (shown.level < maxLevel) hint = `Level ${shown.level + 1} at ${next} XP unlocks an upgrade offer.`;
  else hint = 'Max level';

  return {
    unitId,
    kind: shown.kind,
    name: displayName(shown),
    level: shown.level,
    maxLevel,
    xp: shown.xp,
    nextLevelXp: next,
    levelXp: econ.levelXp[shown.level - 1] ?? 0,
    wrecked: shown.wrecked,
    kills: shown.kills,
    owned,
    offer,
    offerLevel: rec.offer?.level ?? null,
    hint,
  };
}
