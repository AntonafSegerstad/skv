# Vibe-Lab Workshop

Det här är övningsrepot för gruppernas moduler. Grundmallen innehåller en webbsida och ett litet status-API. Uppgiftsbeskrivning och gruppnummer delas vid workshopstart.

## Få åtkomst

1. Ge workshopledaren ditt GitHub-användarnamn.
2. Logga in på det kontot och acceptera repositoryinbjudan från GitHub.
3. Öppna [Vibe-Lab Workshop](https://github.com/AntonafSegerstad/vibe-lab-workshop). Om GitHub visar 404, kontrollera att inbjudan är accepterad och att du är inloggad på rätt konto.

## Öppna i Codespaces

1. Öppna repot och välj **Code → Codespaces → Create codespace on main**.
2. Öppna terminalen. Skapa gruppens branch från `main`, exempelvis `git switch -c grupp-01`. Om gruppens branch redan finns på GitHub kör du `git fetch origin` och `git switch --track origin/grupp-01`. Använd gruppens tilldelade nummer.
3. Kör `node server.mjs`. Öppna port **3000** från fliken **Ports**. När du klickar på **Visa serverstatus** ska sidan visa aktuell servertid.
4. Redigera `index.html`. Ladda om förhandsvisningen efter ändringar. Starta om servern om du ändrar `server.mjs`.
5. Committa och pusha till gruppens branch, till exempel `git push -u origin grupp-01`. Öppna en pull request mot `main` när workshopledaren ber om granskning.

## Kör lokalt

```bash
git clone https://github.com/AntonafSegerstad/vibe-lab-workshop.git
cd vibe-lab-workshop
node server.mjs
```

Öppna [http://localhost:3000/](http://localhost:3000/). Använd samma gruppbranch även vid lokal utveckling.

## För workshopledaren

Samla in GitHub-användarnamn och bjud in deltagarna via **Settings → Collaborators → Add people**. Varje utvecklare accepterar sin egen inbjudan. En collaborator har läs- och skrivåtkomst till detta privata repo. Dela ut en branch per grupp och prova med ett deltagarkonto att repot öppnas och att gruppen kan pusha till sin branch.

## Öppna labbet och livevyn

- [Harness Lab](https://harness-lab.onrender.com/) öppnar labbets inloggning. Använd PIN-koden som workshopledaren delar ut.
- [Vibe-Labs publicerade grundmall](https://vass-vibe-lab-template.onrender.com/) visar startläget. Workshopledaren delar gruppens egen liveadress när den finns.

[GitHubs guide för inbjudningar](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/repository-access-and-collaboration/inviting-collaborators-to-a-personal-repository) · [GitHubs guide för Codespaces](https://docs.github.com/en/codespaces/developing-in-a-codespace/creating-a-codespace-for-a-repository)
