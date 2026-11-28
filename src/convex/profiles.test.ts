import { expect, test } from 'vite-plus/test';
import { checkUsername } from './profiles';

test('usernames are normalized before validation', () => {
	expect(checkUsername('  Lucky \t  Otter ')).toEqual({ ok: true, username: 'Lucky Otter' });
	expect(checkUsername('D’Artagnan ʼOk')).toEqual({ ok: true, username: "D'Artagnan 'Ok" });
	// "й" written as и + combining breve is composed and counts once.
	expect(checkUsername('Й'.normalize('NFD') + 'о')).toEqual({ ok: true, username: 'Йо' });
	expect(checkUsername('Мар’яна-2')).toEqual({ ok: true, username: "Мар'яна-2" });
});

test('usernames need 2 to 24 allowed characters with a letter or digit', () => {
	expect(checkUsername(' a ')).toEqual({ ok: false, error: 'length' });
	// Two Hangul leading jamo join into one grapheme, as does и + combining breve.
	expect(checkUsername('ᄀᄀ')).toEqual({ ok: false, error: 'length' });
	expect(checkUsername('й')).toEqual({ ok: false, error: 'length' });
	expect(checkUsername('x'.repeat(25))).toEqual({ ok: false, error: 'length' });
	expect(checkUsername('й'.repeat(24))).toEqual({ ok: true, username: 'й'.repeat(24) });
	expect(checkUsername('Lucky_Otter')).toEqual({ ok: false, error: 'characters' });
	expect(checkUsername('Otter 🦦')).toEqual({ ok: false, error: 'characters' });
	expect(checkUsername('---')).toEqual({ ok: false, error: 'letter' });
	expect(checkUsername("'' ")).toEqual({ ok: false, error: 'letter' });
});
