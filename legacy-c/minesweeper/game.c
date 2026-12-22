#include<stdio.h>
#include"game.h"
void InitBoard(char board[ROWS][COLS],int r,int c,char set)
{
    int i = 0;
    int j = 0;
    for(i = 0;i < r;i++)
    {
        for(j = 0;j < c;j++)
        {
            board[i][j] =set;
        }
    }
}

void DisplayBoard(char board[ROWS][COLS],int r,int c)
{
    int i = 0;
    int j = 0;
    for(int k = 0;k <= c;k++)
    {
        printf("%d ",k);
    }
    printf("\n");
    for(i = 1;i <= r;i++)
    {
        printf("%d ",i);
        for(j = 1;j <= c;j++)
        {
            printf("%c ",board[i][j]);
        }
        printf("\n");
    }
    printf("\n");
}

void MineSet(char board[ROWS][COLS],int r,int c)
{
    int count = 10;
    while(count)
    {
        int x = rand() % r + 1;
        int y = rand() % c + 1;
        if(board[x][y] == '0')
        {
            board[x][y] ='1';
            count--;
        }
    }

}

static size_t GetMineCount(char mine[ROWS][COLS],int x,int y)
{
    return mine[x-1][y]+mine[x-1][y-1]+
    mine[x][y-1]+mine[x+1][y-1]+
    mine[x+1][y]+mine[x+1][y+1]+
    mine[x][y+1]+mine[x-1][y+1] - 8*'0';
}

static void ImproveMine(char mine[ROWS][COLS],char show[ROWS][COLS],int x,int y)
{
    for (int dx = -1; dx <= 1; dx++)
    {
        for (int dy = -1; dy <= 1; dy++)
        {
            if (dx == 0 && dy == 0) continue;              // 跳过自己

            int nx = x + dx;
            int ny = y + dy;

            if (nx < 1 || nx > ROW || ny < 1 || ny > COL) continue; // 越界 → 停
            if (show[nx][ny] != '*') continue;                       // 已翻开 → 停

            int count = GetMineCount(mine, nx, ny);
            show[nx][ny] = count + '0';                    // 写数字

            if (count == 0)                                // 也是空的才继续扩散
                ImproveMine(mine, show, nx, ny);
        }
    }
}

void FindMine(char mine[ROWS][COLS], char show[ROWS][COLS], int r, int c)
{
    int x = 0, y = 0;
    int win = 0;
    while (win < r*c - EASY_COUNT)
    {
        printf("please input your row and col\n");
        scanf("%d %d", &x, &y);

        if (x < 1 || x > r || y < 1 || y > c)
        {
            printf("Please input again\n");
            continue;
        }
        if (show[x][y] != '*')
        {
            printf("The position has been marked\n");
            continue;
        }
        if (mine[x][y] == '1')
        {
            printf("You are fail.Game over\n");
            DisplayBoard(mine, ROW, COL);
            break;
        }

        int count = GetMineCount(mine, x, y);
        show[x][y] = (char)count + '0';
        if (count == 0)
            ImproveMine(mine, show, x, y);

        win = 0;                                  // 重新数已翻开的格子
        for (int i = 1; i <= r; i++)
            for (int j = 1; j <= c; j++)
                if (show[i][j] != '*') win++;

        DisplayBoard(show, ROW, COL);
    }
    if (win == r*c - EASY_COUNT)
    {
        printf("Congratulation!You win!\n");
        DisplayBoard(mine, ROW, COL);
    }
}




