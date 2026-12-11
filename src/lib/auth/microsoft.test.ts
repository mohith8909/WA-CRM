import { describe, expect, it } from 'vitest';
import {
  emailDomain,
  isEmailDomainAllowed,
  microsoftRedirectTo,
  parseAllowedDomains,
  parseAuthProviders,
  postSignInPath,
} from './microsoft';

describe('parseAuthProviders', () => {
  it('defaults to password only', () => {
    expect(parseAuthProviders(undefined)).toEqual({
      password: true,
      microsoft: false,
    });
    expect(parseAuthProviders('')).toEqual({
      password: true,
      microsoft: false,
    });
  });

  it('reads microsoft only', () => {
    expect(parseAuthProviders('microsoft')).toEqual({
      password: false,
      microsoft: true,
    });
  });

  it('reads both, case and spacing insensitive', () => {
    expect(parseAuthProviders(' Password , MICROSOFT ')).toEqual({
      password: true,
      microsoft: true,
    });
  });

  it('accepts azure as an alias', () => {
    expect(parseAuthProviders('azure')).toEqual({
      password: false,
      microsoft: true,
    });
  });

  it('falls back to password when nothing is recognised', () => {
    expect(parseAuthProviders('google,github')).toEqual({
      password: true,
      microsoft: false,
    });
  });
});

describe('postSignInPath / microsoftRedirectTo', () => {
  it('goes to the dashboard without an invite', () => {
    expect(postSignInPath(null)).toBe('/dashboard');
    expect(microsoftRedirectTo('https://crm.example.in', null)).toBe(
      'https://crm.example.in/auth/callback?next=%2Fdashboard'
    );
  });

  it('goes to the invite page with an invite, encoding the token', () => {
    expect(postSignInPath('a b/c')).toBe('/join/a%20b%2Fc');
    expect(microsoftRedirectTo('https://crm.example.in/', 'tok')).toBe(
      'https://crm.example.in/auth/callback?next=%2Fjoin%2Ftok'
    );
  });
});

describe('allowed email domains', () => {
  const allowed = parseAllowedDomains(' YourAgency.in, @youragency.com ,');

  it('parses a lowercase set without @', () => {
    expect([...allowed].sort()).toEqual(['youragency.com', 'youragency.in']);
  });

  it('extracts the domain', () => {
    expect(emailDomain('Asha@YourAgency.IN')).toBe('youragency.in');
    expect(emailDomain('no-at-sign')).toBeNull();
    expect(emailDomain('@missinglocal.in')).toBeNull();
    expect(emailDomain('trailing@')).toBeNull();
    expect(emailDomain(null)).toBeNull();
  });

  it('allows listed domains only', () => {
    expect(isEmailDomainAllowed('asha@youragency.in', allowed)).toBe(true);
    expect(isEmailDomainAllowed('ravi@YOURAGENCY.com', allowed)).toBe(true);
    expect(isEmailDomainAllowed('x@gmail.com', allowed)).toBe(false);
    expect(isEmailDomainAllowed('x@youragency.in.evil.com', allowed)).toBe(
      false
    );
    expect(isEmailDomainAllowed(undefined, allowed)).toBe(false);
  });

  it('allows everyone when no list is set', () => {
    expect(isEmailDomainAllowed('x@gmail.com', new Set())).toBe(true);
  });
});
