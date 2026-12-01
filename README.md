# Vibe-Lab Workshop

Det här är övningsrepot för gruppernas moduler. Grundmallen innehåller en webbsida och ett litet status-API. Uppgiftsbeskrivning och gruppnummer delas vid workshopstart.

## Få åtkomst

1. Ge workshopledaren ditt GitHub-användarnamn.
2. Logga in på det kontot och acceptera repositoryinbjudan från GitHub.
3. Öppna [Vibe-Lab Workshop](https://github.com/AntonafSegerstad/skv). Om GitHub visar 404, kontrollera att inbjudan är accepterad och att du är inloggad på rätt konto.

## Jobba i IntelliJ IDEA

Du behöver IntelliJ IDEA, Git och Node.js. Kontrollera i IntelliJ-terminalen att `git --version` och `node --version` fungerar.

1. Välj **Git → Clone** i IntelliJ. Om Git-menyn saknas, välj **VCS → Get from Version Control**. Klona `https://github.com/AntonafSegerstad/skv.git` och öppna projektet. Logga in med GitHub-kontot som accepterade inbjudan om IntelliJ ber om det.
2. Öppna **Terminal** i IntelliJ och välj din tilldelade branch. Använd gruppens eller deltagarens tilldelade namn. I exemplen heter den `grupp-01`.
   - Ny branch från grundmallen: `git fetch origin` följt av `git switch -c grupp-01 origin/main`.
   - Branch som redan finns på GitHub: `git fetch origin` följt av `git switch --track origin/grupp-01`.
   - Branch som redan finns lokalt: `git switch grupp-01`.
3. Kör `node server.mjs` i terminalen och öppna [http://localhost:3000/](http://localhost:3000/) i webbläsaren. Klicka på **Visa serverstatus**. Sidan ska visa aktuell servertid.
4. Vibe-koda i den öppnade projektmappen. Börja i `index.html`. Spara och ladda om webbläsaren för att se ändringar. Starta om servern om du ändrar `server.mjs`.
5. Granska ändringarna i IntelliJ och committa dem. Första gången du pushar branchen kan du köra `git push -u origin grupp-01` i terminalen. Öppna en pull request mot `main` när workshopledaren ber om granskning.

## För workshopledaren

Samla in GitHub-användarnamn och bjud in deltagarna via **Settings → Collaborators → Add people**. Varje utvecklare accepterar sin egen inbjudan. En collaborator har läs- och skrivåtkomst till detta privata repo. Dela ut en branch per grupp, eller per deltagare vid individuellt arbete. Prova med ett deltagarkonto att repot går att klona i IntelliJ och att deltagaren kan pusha till sin branch.

## Öppna labbet och livevyn

- [Harness Lab](https://harness-lab.onrender.com/) öppnar labbets inloggning. Använd PIN-koden som workshopledaren delar ut.
- [Vibe-Labs publicerade grundmall](https://vass-vibe-lab-template.onrender.com/) visar startläget. Workshopledaren delar gruppens egen liveadress när den finns.

[GitHubs guide för inbjudningar](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/repository-access-and-collaboration/inviting-collaborators-to-a-personal-repository) · [JetBrains guide för att klona från GitHub](https://www.jetbrains.com/help/idea/manage-projects-hosted-on-github.html)
