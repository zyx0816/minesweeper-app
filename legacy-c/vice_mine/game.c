#include"game.h"

void Initboard(char board[ROWS][COLS],int r,int c,char set)
{
    int i = 0;
    int j = 0;
    for(i=0;i<r;i++)
    {
        for(j=0;j<c;j++)
        {
            board[i][j] = set;
        }
    }
}

void Displayboard(char board[ROWS][COLS],int r,int c)
{
    int i = 0;
    int j = 0;
    for(int k = 0;k <= r;k++)
        printf("%d ",k);
    printf("\n");
    for(i=1;i<=r;i++)
    {
        printf("%d ",i);
        for(j=1;j<=c;j++)
        {
            printf("%c ",board[i][j]);
        }
        printf("\n");
    }
    printf("\n");
}

void Setmine(char board[ROWS][COLS],int r,int c)
{
    int count = Setcount;
    while(count)
    {
        int x = rand() % r + 1;
        int y = rand() % c + 1;

        if(board[x][y] =='0')
        {
            board[x][y] = '1';
            count--;
        }
    }
}

static size_t Getminecount(char mine[ROWS][COLS],int x,int y)
{
    return mine[x-1][y]+mine[x-1][y-1]+
    mine[x][y-1]+mine[x+1][y-1]+
    mine[x+1][y]+mine[x+1][y+1]+
    mine[x][y+1]+mine[x-1][y+1] - 8*'0';
}

void Findmine(char mine[ROWS][COLS],char show[ROWS][COLS],int r,int c)
{
    int x = 0;
    int y = 0;
    int win = 0;

    while(win<=r*c-Setcount)
    {
        printf("请输入对应的坐标\n");
        scanf("%d %d",&x,&y);

        if(x < 1 || x > r || y < 1 || y > c) // 先判越界
        {
            printf("坐标越界\n");
            continue;
        }

        if(show[x][y] != '*')
            printf("该坐标已经被排查过\n");

        if(mine[x][y] == '1')
        {
            printf("很遗憾,您失败了\n");
            Displayboard(mine,r,c);
            break;
        }

        int count = Getminecount(mine,x,y);
        show[x][y] = count +'0';
        win++;
        Displayboard(show,r,c);
    }
    if(win == r*c - Setcount)
    {
    printf("恭喜你,成功了\n");
    Displayboard(mine,ROW,COL);
    }
}
