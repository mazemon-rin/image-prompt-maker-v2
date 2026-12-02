import { dictionary } from './prompt-dictionary.mjs';

export function createPromptModel(overrides = {}) {
  return {
    version: 1,
    subject: '',
    character: null,
    characterUsage: 'without-character',
    characterMode: 'free-character',
    outfitStyle: '',
    sceneryComposition: '',
    style: 'anime',
    composition: 'bust-up',
    lighting: 'natural-light',
    adjustments: { detail: 2, color: 2, background: 2, mood: 2 },
    negative: [],
    // Optional, legacy-safe guidance for user-attached reference images and edits.
    references: [],
    preserve: [],
    change: [],
    adapter: 'generic',
    textOverlay: { enabled: false, content: '', style: 'simple', layout: 'center-large', position: 'center', size: 'medium', avoidSubjectOverlap: true },
    ...overrides,
    adjustments: { detail: 2, color: 2, background: 2, mood: 2, ...(overrides.adjustments || {}) },
    textOverlay: { enabled: false, content: '', style: 'simple', layout: 'center-large', position: 'center', size: 'medium', avoidSubjectOverlap: true, ...(overrides.textOverlay || {}) }
  };
}

export function buildCore(model) {
  const m = createPromptModel(model);
  const outfitLabels = { casual: 'casual clothing', smart: 'smart casual clothing', sporty: 'sporty clothing', outer: 'outerwear', uniform: 'uniform', summer: 'summer clothing', winter: 'winter clothing', unique: 'distinctive clothing' };
  const composition = m.characterUsage === 'without-character' && m.sceneryComposition ? dictionary.sceneryComposition[m.sceneryComposition] || dictionary.sceneryComposition.standard : dictionary.composition[m.composition];
  const usesCharacter = Object.prototype.hasOwnProperty.call(model, 'characterUsage') ? m.characterUsage === 'with-character' : Boolean(m.character?.prompt);
  const personInstruction = usesCharacter
    ? m.characterMode === 'character-sheet'
      ? 'include the person from the referenced Character Sheet image in the scene; preserve the same face, perceived age, hairstyle, hair color, eyes, body proportions, height ratio, and distinctive features'
      : 'include a person in the scene without fixing gender, age, or appearance'
    : '';
  const parts = [m.subject.trim(), personInstruction, usesCharacter ? m.character?.prompt || '' : '', dictionary.style[m.style], composition, dictionary.lighting[m.lighting]];
  const referenceLines = (m.references || []).filter((item) => item && String(item.role || '').trim()).map((item, index) => `Reference image ${index + 1} role: ${String(item.role).trim()}${item.details ? `; use it for ${String(item.details).trim()}` : ''}.`);
  if (referenceLines.length) parts.push(referenceLines.join(' '));
  if (m.preserve?.length) parts.push(`Keep unchanged: ${m.preserve.map(String).map((item) => item.trim()).filter(Boolean).join('; ')}.`);
  if (m.change?.length) parts.push(`Change only: ${m.change.map(String).map((item) => item.trim()).filter(Boolean).join('; ')}.`);
  if (usesCharacter && m.outfitStyle) {
    if (m.characterMode === 'character-sheet') parts.push(`Keep the same character identity, face, perceived age, hairstyle, hair color, eyes, body proportions and distinctive features. Change only the outfit according to the selected style: ${outfitLabels[m.outfitStyle] || m.outfitStyle}. Prioritize this selected outfit over the Character Sheet base outfit.`);
    else parts.push(`Create the character wearing ${outfitLabels[m.outfitStyle] || m.outfitStyle}.`);
  } else if (usesCharacter && m.characterMode === 'character-sheet') {
    parts.push('keep the Character Sheet or reference image outfit, colors, and accessories consistent');
  }
  for (const key of Object.keys(dictionary.adjustment)) parts.push(dictionary.adjustment[key][Math.max(0, Math.min(4, Number(m.adjustments[key] ?? 2)))]);
  if (m.textOverlay.enabled && m.textOverlay.content.trim()) {
    const t = m.textOverlay;
    parts.push(`Required text (exact, verbatim, render exactly once, no extra characters): "${t.content.trim()}". Place it in ${dictionary.textStyle[t.style] || dictionary.textStyle.simple}, ${dictionary.textLayout[t.layout] || dictionary.textLayout['center-large']}, at the ${dictionary.textPosition[t.position] || dictionary.textPosition.center}, in a ${dictionary.textSize[t.size] || dictionary.textSize.medium} size`);
    if (t.avoidSubjectOverlap) parts.push('do not cover the main subject or face, use available whitespace');
  }
  return parts.filter(Boolean).join(', ');
}

export function adaptPrompt(model, adapter = model.adapter || 'generic') {
  const core = buildCore(model);
  const negatives = (model.negative || []).filter((id) => !(model.textOverlay?.enabled && id === 'text')).map((id) => dictionary.negative[id]).filter(Boolean);
  if (adapter === 'chatgpt') return `Create an image based on this description:\n${core}${negatives.length ? `\nAvoid: ${negatives.join(', ')}` : ''}`;
  if (adapter === 'gemini') return `Image prompt:\n${core}${negatives.length ? `\nPlease avoid ${negatives.join(', ')}.` : ''}`;
  return `${core}${negatives.length ? `\nNegative: ${negatives.join(', ')}` : ''}`;
}

/** Build a focused image-edit prompt without changing the stored PromptModel schema. */
export function buildRepairPrompt({ target, change, preserve = [], exclusions = [] } = {}, adapter = 'generic') {
  const targetText = String(target || '').trim();
  const changes = (Array.isArray(change) ? change : [change]).map((item) => String(item || '').trim()).filter(Boolean);
  const preserved = (Array.isArray(preserve) ? preserve : [preserve]).map((item) => String(item || '').trim()).filter(Boolean);
  const excluded = (Array.isArray(exclusions) ? exclusions : [exclusions]).map((item) => String(item || '').trim()).filter(Boolean);
  if (!targetText || !changes.length) return '';
  const sections = [
    `Edit target: ${targetText}.`,
    `Change only: ${changes.join('; ')}.`,
    preserved.length ? `Keep unchanged: ${preserved.join('; ')}.` : '',
    excluded.length ? `Do not add: ${excluded.join('; ')}.` : '',
    'Inspect the edited result against these requirements.'
  ].filter(Boolean);
  const core = sections.join('\n');
  if (adapter === 'chatgpt') return `Edit the provided image.\n${core}`;
  if (adapter === 'gemini') return `Image edit instructions:\n${core}`;
  return core;
}

export function createCharacterSheetModel(overrides = {}) {
  return { characterType: overrides.characterType || 'unspecified', outfitStyle: overrides.outfitStyle || '', characterInfo: { name: '', age: '', gender: '', hair: '', eyes: '', outfit: '', body: '', features: '', fixed: '', ...(overrides.characterInfo || {}) }, views: true, expressions: true, details: true, adapter: overrides.adapter || 'generic' };
}

export function buildCharacterSheetPrompt(model, adapter = model.adapter || 'generic') {
  const info = model.characterInfo || {};
  const typeLabels = { male: 'male character', female: 'female character', unspecified: '' };
  const outfitLabels = { casual: 'casual', smart: 'smart casual', sporty: 'sporty', outer: 'outerwear', uniform: 'uniform', summer: 'summer clothing', winter: 'winter clothing', unique: 'distinctive clothing' };
  const typedDetails = [typeLabels[model.characterType] || '', model.outfitStyle ? `preferred outfit mood: ${outfitLabels[model.outfitStyle] || model.outfitStyle}` : ''].filter(Boolean);
  const details = [...typedDetails, ...Object.entries(info).filter(([, value]) => String(value).trim()).map(([key, value]) => `${key}: ${String(value).trim()}`)].join(', ');
  const outfitRule = model.outfitStyle || info.outfit ? 'Keep the same face, perceived age, hairstyle, hair color, eyes, body proportions, height ratio, and distinctive features while changing only the clothing. If a specific outfit is written by the user, prioritize that specific outfit over the selected outfit mood.' : '';
  const core = `Using the attached reference image as the highest priority, create an organized character sheet for the same character. ${details ? `Optional character information: ${details}. ` : ''}Show full-body views from front, three-quarter, side, and back; face views from front, three-quarter, and side; expressions including neutral, smiling, surprised, and worried or sad; and clear details of hair, eyes, outfit, shoes, accessories, and distinctive features. Keep the face, perceived age, hairstyle, hair color, eyes, body proportions, outfit, colors, accessories, and unique traits consistent in every view. ${outfitRule} Do not change the face, age, clothes, or accessories unless the selected outfit change specifically requests a clothing-only change. Do not add extra people or objects. Use a simple background, separate each view clearly, and format everything as a readable character sheet. Attach the reference image with this prompt.`;
  if (adapter === 'chatgpt') return `Create an image based on this character sheet instruction:\n${core}`;
  if (adapter === 'gemini') return `Character sheet image prompt:\n${core}`;
  return core;
}
