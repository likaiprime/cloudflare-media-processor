# Privacy & Security Checklist

This document helps ensure that no sensitive information is committed to the repository.

## ✅ Completed

### Credentials & Secrets
- [x] Removed all actual API keys from code
- [x] Removed all project IDs from examples
- [x] Removed all callback secrets from examples
- [x] Replaced with placeholder values (YOUR_API_KEY, etc.)

### Personal Domains
- [x] Removed *.likaiprime.workers.dev
- [x] Removed debug.dreamega.ai
- [x] Removed pub.dreamega.ai
- [x] Removed cdn.genmusic.im
- [x] Removed tempfile.aiquickdraw.com
- [x] Replaced with example.com or YOUR-SUBDOMAIN placeholders

### Environment Files
- [x] .env.local - Added to .gitignore
- [x] .env.test - Added to .gitignore
- [x] .env.example - Cleaned of sensitive data
- [x] .env.test.example - Cleaned of sensitive data

### Configuration Files
- [x] .claude/ - Added to .gitignore for local settings
- [x] All wrangler.toml files reviewed (no hardcoded secrets)

### Test Files
- [x] tests/integration/media-processor.test.ts - Cleaned
- [x] tests/integration/end-to-end.test.ts - Cleaned
- [x] Removed hardcoded bucket names
- [x] Removed actual test URLs

### Documentation
- [x] README.md - No sensitive info
- [x] MIGRATION.md - Cleaned
- [x] README.integration-tests.md - Cleaned
- [x] All other .md files reviewed

## 🔍 What to Check Before Committing

1. **Search for domains:**
   ```bash
   grep -r "likaiprime\|dreamega\|genmusic\|aiquickdraw" . \
     --exclude-dir=node_modules \
     --exclude-dir=.git \
     --exclude-dir=.wrangler \
     --exclude=".env.local"
   ```

2. **Search for credentials:**
   ```bash
   grep -r "5b8c9ab4\|vmt3ZEyr\|88a3f825" . \
     --exclude-dir=node_modules \
     --exclude-dir=.git \
     --exclude-dir=.wrangler \
     --exclude=".env.local"
   ```

3. **Check .gitignore coverage:**
   ```bash
   git status --ignored
   ```

4. **Review staged changes:**
   ```bash
   git diff --staged
   ```

## 📋 Files That Should NOT Be Committed

These files are gitignored and should remain local:

- `.env.local` - Your actual credentials
- `.env.test` - Your actual test credentials
- `.env` - Any local environment config
- `.claude/settings.local.json` - Local Claude settings
- `.wrangler/` - Wrangler state and cache
- `node_modules/` - Dependencies

## 📝 Files Safe to Commit

These files have been cleaned and are safe for public repos:

- `.env.example` - Template with placeholders
- `.env.test.example` - Test template with placeholders
- `tests/**/*.test.ts` - Tests with example URLs
- `docs/**/*.md` - Documentation
- All source code files

## 🚀 Before Making Repo Public

1. [ ] Run privacy checks above
2. [ ] Review all files in `git status`
3. [ ] Ensure `.gitignore` is comprehensive
4. [ ] Check GitHub secrets are not in code
5. [ ] Update README with generic setup instructions
6. [ ] Remove this checklist (or keep for reference)

## 🔄 Regular Maintenance

When adding new features:

1. **Never hardcode** credentials, secrets, or personal domains
2. **Always use** environment variables for sensitive data
3. **Use placeholders** in examples and documentation
4. **Update .gitignore** if adding new sensitive files
5. **Review diffs** before committing

## 📚 Reference

Safe placeholder formats:

- URLs: `https://YOUR-SUBDOMAIN.workers.dev` or `https://example.com`
- IDs: `YOUR_PROJECT_ID`, `YOUR_API_KEY`
- Secrets: `YOUR_CALLBACK_SECRET`
- Buckets: `your-bucket-name`
- Domains: `example.com`, `your-domain.com`

