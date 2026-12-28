import { describe, expect, it } from 'vitest';
import { drainReasonMax, STORE_TEXT_MAX, SUPERVISION_MAX } from '../../data/validate';
import {
  actionTitle,
  confirmLabel,
  journalLead,
  leftOutText,
  noticeTitle,
  nodesText,
  reasonHint,
  reasonRuleOf,
  systemsOf,
  type DialogKey,
} from './actionText';

const four = ['c301', 'c302', 'c303', 'c304'];

describe('actionText', () => {
  it('names one node, and counts more: what the action and silence titles say', () => {
    expect(nodesText(['c017'])).toBe('c017');
    expect(nodesText(four)).toBe('4 nodes');
  });

  it('one title rule: the ask\'s form, with "N nodes" past one', () => {
    const titles: Record<DialogKey, [string, string]> = {
      ack: ['Acknowledge error on c017', 'Acknowledge error on 4 nodes'],
      maintStart: ['Start maintenance on c017', 'Start maintenance on 4 nodes'],
      maintStop: ['End maintenance on c017', 'End maintenance on 4 nodes'],
      drain: ['Drain c017', 'Drain 4 nodes'],
      takeOut: ['Take c017 out of production', 'Take 4 nodes out of production'],
      resume: ['Resume c017', 'Resume 4 nodes'],
      powerOn: ['Power on c017', 'Power on 4 nodes'],
      powerOff: ['Power off c017', 'Power off 4 nodes'],
      powerReset: ['Power reset c017', 'Power reset 4 nodes'],
      bootPxe: ['Next boot: network (PXE) on c017', 'Next boot: network (PXE) on 4 nodes'],
      bootDisk: ['Next boot: disk on c017', 'Next boot: disk on 4 nodes'],
      bootBios: ['Next boot: BIOS setup on c017', 'Next boot: BIOS setup on 4 nodes'],
      expireSilence: ['Expire silence on c017', 'Expire silence on 4 nodes'],
    };
    for (const [key, [one, many]] of Object.entries(titles) as [DialogKey, [string, string]][]) {
      expect(actionTitle(key, ['c017']), key).toBe(one);
      expect(actionTitle(key, four), key).toBe(many);
    }
  });

  it('a notice has the title of the dialog past one node, and names one after the action', () => {
    expect(noticeTitle('ack', ['c017'])).toBe('Acknowledge error c017');
    expect(noticeTitle('takeOut', ['c017'])).toBe('Take out of production c017');
    expect(noticeTitle('silence', ['c017'])).toBe('Silence c017');
    expect(noticeTitle('ack', four)).toBe('Acknowledge error on 4 nodes');
    expect(noticeTitle('takeOut', four)).toBe('Take 4 nodes out of production');
    expect(noticeTitle('silence', four)).toBe('Silence 4 nodes');
    expect(noticeTitle('probe', four)).toBe('Probe now on 4 nodes');
  });

  it('Confirm reads like the title; Take out keeps its own word', () => {
    expect(confirmLabel('drain', four)).toBe('Drain 4 nodes');
    expect(confirmLabel('ack', ['c017'])).toBe('Acknowledge error on c017');
    expect(confirmLabel('powerReset', four)).toBe('Power reset 4 nodes');
    expect(confirmLabel('takeOut', ['c017'])).toBe('Take out c017');
    expect(confirmLabel('takeOut', four)).toBe('Take out 4 nodes');
    expect(confirmLabel('expireSilence', four)).toBe('Expire silence on 4 nodes');
  });

  it("each action's limit, dash rule and danger, Take out with the drain's", () => {
    expect(reasonRuleOf('drain', 'jdoe')).toEqual({
      max: drainReasonMax('jdoe'),
      noLeadingDash: true,
      danger: true,
    });
    expect(reasonRuleOf('takeOut', 'jdoe')).toEqual(reasonRuleOf('drain', 'jdoe'));
    expect(reasonRuleOf('ack', 'jdoe')).toEqual({
      max: SUPERVISION_MAX,
      noLeadingDash: false,
      danger: false,
    });
    expect(reasonRuleOf('powerOff', 'jdoe')).toEqual({
      max: STORE_TEXT_MAX,
      noLeadingDash: false,
      danger: true,
    });
    expect(reasonRuleOf('powerReset', 'jdoe').danger).toBe(true);
    expect(reasonRuleOf('resume', 'jdoe')).toEqual({
      max: STORE_TEXT_MAX,
      noLeadingDash: false,
      danger: false,
    });
    expect(reasonRuleOf('bootPxe', 'jdoe').danger).toBe(false);
    // Alertmanager takes no reason to expire: the journal keeps it.
    expect(reasonRuleOf('expireSilence', 'jdoe')).toEqual({
      max: STORE_TEXT_MAX,
      noLeadingDash: false,
      danger: false,
    });
  });

  it('names the system each action goes to', () => {
    expect(systemsOf('drain')).toEqual(['Slurm']);
    expect(systemsOf('maintStart')).toEqual(['Supervision']);
    expect(systemsOf('powerReset')).toEqual(['Operation']);
    expect(systemsOf('takeOut')).toEqual(['Slurm', 'Supervision']);
    expect(systemsOf('expireSilence')).toEqual(['Alertmanager']);
  });

  it('says where the reason goes', () => {
    expect(reasonHint('drain', 'jdoe')).toBe('Slurm shows it as the drain reason: [jdoe] …');
    expect(reasonHint('takeOut', 'jdoe')).toBe('Slurm shows it as the drain reason: [jdoe] …');
    expect(reasonHint('maintStart', 'jdoe')).toBe('Supervision keeps it with the maintenance.');
    expect(reasonHint('maintStop', 'jdoe')).toBe('Supervision keeps it with the maintenance.');
    expect(reasonHint('ack', 'jdoe')).toBe('Kept in the BBUI journal, signed jdoe.');
    expect(reasonHint('powerOn', 'jdoe')).toBe('Kept in the BBUI journal, signed jdoe.');
    expect(reasonHint('expireSilence', 'jdoe')).toBe('Kept in the BBUI journal, signed jdoe.');
  });

  it('names the left-out nodes by their word, folded past 16', () => {
    expect(leftOutText([])).toBeNull();
    expect(
      leftOutText([
        { host: 'c301', why: 'already on' },
        { host: 'c302', why: 'already on' },
        { host: 'n001', why: 'not a Slurm node' },
      ])
    ).toBe('Left out: c301, c302 (already on); n001 (not a Slurm node)');
    const many = Array.from({ length: 17 }, (_, i) => ({
      host: `c${String(i + 1).padStart(3, '0')}`,
      why: 'already drained',
    }));
    expect(leftOutText(many)).toBe('Left out: c[001-017] (already drained)');
  });

  it('says who did what in the journal, with every verb', () => {
    const verbs: Record<DialogKey, string> = {
      ack: 'acknowledged the error of',
      maintStart: 'started maintenance on',
      maintStop: 'ended maintenance on',
      takeOut: 'took out of production',
      drain: 'drained',
      resume: 'resumed',
      powerOn: 'powered on',
      powerOff: 'powered off',
      powerReset: 'reset',
      bootPxe: 'set the next boot to network (PXE) on',
      bootDisk: 'set the next boot to disk on',
      bootBios: 'set the next boot to BIOS setup on',
      expireSilence: 'expired the silences on',
    };
    for (const [key, verb] of Object.entries(verbs) as [DialogKey, string][]) {
      expect(journalLead({ key, hosts: four, by: 'jdoe' }), key).toBe(`jdoe ${verb} c[301-304]`);
    }
  });
});
